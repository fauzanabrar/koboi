package com.koboi.duelcepat;

import android.content.Context;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.net.wifi.WifiManager;
import android.os.Build;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Enumeration;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.atomic.AtomicBoolean;
import org.json.JSONObject;

@CapacitorPlugin(name = "LanDuel")
public class LanDuelPlugin extends Plugin {
    private static final String SERVICE_TYPE = "_koboi._tcp.";
    private static final int DEFAULT_PORT = 3001;
    private static final int DISCOVERY_UDP_PORT = 3002;
    private static final String DISCOVER_PROBE = "KOBOI_DISCOVER";

    private WifiManager.WifiLock wifiLock;
    private WifiManager.MulticastLock multicastLock;
    private NsdManager nsdManager;

    private LanHttpWsServer server;
    private NsdManager.RegistrationListener registrationListener;
    private DatagramSocket hostUdpSocket;
    private Thread hostUdpThread;
    private volatile boolean hosting = false;
    private volatile String activeRoomCode = "";
    private volatile String activeHostName = "";
    private volatile int activePort = DEFAULT_PORT;

    private NsdManager.DiscoveryListener discoveryListener;
    private final ConcurrentLinkedQueue<NsdServiceInfo> resolveQueue = new ConcurrentLinkedQueue<>();
    private final AtomicBoolean resolvingNsd = new AtomicBoolean(false);
    private DatagramSocket discoveryUdpSocket;
    private Thread discoveryRecvThread;
    private Thread discoveryProbeThread;
    private volatile boolean discovering = false;

    private static class InterfaceInfo {
        final String ip;
        final String broadcast;
        final String gatewayGuess;
        final int priority;

        InterfaceInfo(String ip, String broadcast, String gatewayGuess, int priority) {
            this.ip = ip;
            this.broadcast = broadcast;
            this.gatewayGuess = gatewayGuess;
            this.priority = priority;
        }
    }

    @Override
    public void load() {
        nsdManager = (NsdManager) getContext().getSystemService(Context.NSD_SERVICE);
    }

    @Override
    protected void handleOnDestroy() {
        stopHostInternal();
        stopDiscoveryInternal();
        releaseNetworkLocks();
        super.handleOnDestroy();
    }

    @PluginMethod
    public void getNetworkInfo(PluginCall call) {
        call.resolve(buildNetworkInfoPayload());
    }

    @PluginMethod
    public void startHost(PluginCall call) {
        int port = call.getInt("port", DEFAULT_PORT);
        String roomCode = call.getString("roomCode", "KOBO");
        String hostName = call.getString("hostName", Build.MODEL != null ? Build.MODEL : "Android");

        stopHostInternal();
        acquireNetworkLocks();

        try {
            activePort = port;
            activeRoomCode = roomCode != null ? roomCode.trim().toUpperCase() : "KOBO";
            activeHostName = hostName != null && !hostName.isEmpty() ? hostName : "Android";

            server = new LanHttpWsServer(port, getContext().getAssets(), new LanHttpWsServer.Listener() {
                @Override
                public void onClientOpen(String clientId) {
                    JSObject ev = new JSObject();
                    ev.put("event", "open");
                    ev.put("clientId", clientId);
                    notifyListeners("lanClientEvent", ev);
                }

                @Override
                public void onClientMessage(String clientId, String message) {
                    JSObject ev = new JSObject();
                    ev.put("event", "message");
                    ev.put("clientId", clientId);
                    ev.put("data", message);
                    notifyListeners("lanClientEvent", ev);
                }

                @Override
                public void onClientClose(String clientId) {
                    JSObject ev = new JSObject();
                    ev.put("event", "close");
                    ev.put("clientId", clientId);
                    notifyListeners("lanClientEvent", ev);
                }
            });
            server.start();
            hosting = true;

            registerNsdService(port, activeRoomCode, activeHostName);
            startHostUdpResponder();

            JSObject res = buildNetworkInfoPayload();
            res.put("ok", true);
            res.put("port", port);
            res.put("roomCode", activeRoomCode);
            res.put("hostName", activeHostName);
            call.resolve(res);
        } catch (Exception e) {
            stopHostInternal();
            call.reject("Gagal memulai server LAN: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void stopHost(PluginCall call) {
        stopHostInternal();
        if (!discovering) releaseNetworkLocks();
        call.resolve();
    }

    @PluginMethod
    public void sendToClient(PluginCall call) {
        String clientId = call.getString("clientId");
        String data = call.getString("data");
        boolean sent = false;
        if (server != null && clientId != null && data != null) {
            sent = server.sendToClient(clientId, data);
        }
        JSObject res = new JSObject();
        res.put("sent", sent);
        call.resolve(res);
    }

    @PluginMethod
    public void closeClient(PluginCall call) {
        String clientId = call.getString("clientId");
        if (server != null && clientId != null) {
            server.closeClient(clientId);
        }
        call.resolve();
    }

    @PluginMethod
    public void startDiscovery(PluginCall call) {
        stopDiscoveryInternal();
        acquireNetworkLocks();
        discovering = true;

        startNsdDiscovery();
        startUdpDiscovery();
        call.resolve(buildNetworkInfoPayload());
    }

    @PluginMethod
    public void stopDiscovery(PluginCall call) {
        stopDiscoveryInternal();
        if (!hosting) releaseNetworkLocks();
        call.resolve();
    }

    private void registerNsdService(int port, String roomCode, String hostName) {
        if (nsdManager == null) return;
        try {
            NsdServiceInfo info = new NsdServiceInfo();
            info.setServiceName("Koboi-" + roomCode);
            info.setServiceType(SERVICE_TYPE);
            info.setPort(port);
            info.setAttribute("room", roomCode);
            info.setAttribute("host", hostName);

            registrationListener = new NsdManager.RegistrationListener() {
                @Override
                public void onServiceRegistered(NsdServiceInfo serviceInfo) {}

                @Override
                public void onRegistrationFailed(NsdServiceInfo serviceInfo, int errorCode) {}

                @Override
                public void onServiceUnregistered(NsdServiceInfo serviceInfo) {}

                @Override
                public void onUnregistrationFailed(NsdServiceInfo serviceInfo, int errorCode) {}
            };

            nsdManager.registerService(info, NsdManager.PROTOCOL_DNS_SD, registrationListener);
        } catch (Exception ignored) {
        }
    }

    private void startHostUdpResponder() {
        hostUdpThread = new Thread(() -> {
            try {
                hostUdpSocket = new DatagramSocket(null);
                hostUdpSocket.setReuseAddress(true);
                hostUdpSocket.setBroadcast(true);
                hostUdpSocket.setSoTimeout(900);
                hostUdpSocket.bind(new InetSocketAddress(DISCOVERY_UDP_PORT));

                byte[] recvBuf = new byte[512];
                long lastBeaconAt = 0;

                while (hosting && !Thread.currentThread().isInterrupted()) {
                    long now = System.currentTimeMillis();
                    if (now - lastBeaconAt >= 900) {
                        lastBeaconAt = now;
                        broadcastHostBeacon(hostUdpSocket);
                    }

                    try {
                        DatagramPacket packet = new DatagramPacket(recvBuf, recvBuf.length);
                        hostUdpSocket.receive(packet);
                        String text = new String(packet.getData(), packet.getOffset(), packet.getLength(), StandardCharsets.UTF_8).trim();
                        if (DISCOVER_PROBE.equals(text)) {
                            byte[] replyBytes = buildBeaconJson(packet.getAddress().getHostAddress());
                            DatagramPacket reply = new DatagramPacket(replyBytes, replyBytes.length, packet.getAddress(), packet.getPort());
                            hostUdpSocket.send(reply);
                        }
                    } catch (java.net.SocketTimeoutException ignored) {
                    }
                }
            } catch (Exception ignored) {
            }
        }, "KoboiLanHostUdp");
        hostUdpThread.setDaemon(true);
        hostUdpThread.start();
    }

    private void broadcastHostBeacon(DatagramSocket socket) {
        byte[] payload = buildBeaconJson(null);
        List<InetAddress> targets = collectBroadcastTargets(false);
        for (InetAddress addr : targets) {
            try {
                DatagramPacket packet = new DatagramPacket(payload, payload.length, addr, DISCOVERY_UDP_PORT);
                socket.send(packet);
            } catch (Exception ignored) {
            }
        }
    }

    private byte[] buildBeaconJson(String requesterIp) {
        try {
            JSONObject obj = new JSONObject();
            obj.put("app", "koboi");
            obj.put("roomCode", activeRoomCode);
            obj.put("hostName", activeHostName);
            obj.put("port", activePort);

            String primaryIp = getPrimaryIp(requesterIp);
            if (primaryIp != null) obj.put("ip", primaryIp);
            return obj.toString().getBytes(StandardCharsets.UTF_8);
        } catch (Exception e) {
            return new byte[0];
        }
    }

    private void startNsdDiscovery() {
        if (nsdManager == null) return;
        resolveQueue.clear();
        resolvingNsd.set(false);

        try {
            discoveryListener = new NsdManager.DiscoveryListener() {
                @Override
                public void onDiscoveryStarted(String regType) {}

                @Override
                public void onServiceFound(NsdServiceInfo service) {
                    if (!discovering) return;
                    if (service.getServiceType() == null || !service.getServiceType().contains("_koboi")) return;
                    resolveQueue.offer(service);
                    drainResolveQueue();
                }

                @Override
                public void onServiceLost(NsdServiceInfo service) {
                    JSObject ev = new JSObject();
                    ev.put("serviceName", service.getServiceName());
                    notifyListeners("lanRoomLost", ev);
                }

                @Override
                public void onDiscoveryStopped(String serviceType) {}

                @Override
                public void onStartDiscoveryFailed(String serviceType, int errorCode) {}

                @Override
                public void onStopDiscoveryFailed(String serviceType, int errorCode) {}
            };

            nsdManager.discoverServices(SERVICE_TYPE, NsdManager.PROTOCOL_DNS_SD, discoveryListener);
        } catch (Exception ignored) {
        }
    }

    private void drainResolveQueue() {
        if (!discovering || nsdManager == null) return;
        if (!resolvingNsd.compareAndSet(false, true)) return;

        NsdServiceInfo next = resolveQueue.poll();
        if (next == null) {
            resolvingNsd.set(false);
            return;
        }

        try {
            nsdManager.resolveService(next, new NsdManager.ResolveListener() {
                @Override
                public void onResolveFailed(NsdServiceInfo serviceInfo, int errorCode) {
                    resolvingNsd.set(false);
                    drainResolveQueue();
                }

                @Override
                public void onServiceResolved(NsdServiceInfo serviceInfo) {
                    try {
                        InetAddress host = serviceInfo.getHost();
                        if (host instanceof Inet4Address) {
                            String ip = host.getHostAddress();
                            int port = serviceInfo.getPort() > 0 ? serviceInfo.getPort() : DEFAULT_PORT;
                            String roomCode = extractAttribute(serviceInfo, "room");
                            if (roomCode.isEmpty() && serviceInfo.getServiceName().startsWith("Koboi-")) {
                                roomCode = serviceInfo.getServiceName().substring("Koboi-".length());
                            }
                            String hostName = extractAttribute(serviceInfo, "host");
                            if (hostName.isEmpty()) hostName = serviceInfo.getServiceName();
                            emitRoomFound(ip, port, roomCode, hostName, serviceInfo.getServiceName(), "mdns");
                        }
                    } finally {
                        resolvingNsd.set(false);
                        drainResolveQueue();
                    }
                }
            });
        } catch (Exception e) {
            resolvingNsd.set(false);
            drainResolveQueue();
        }
    }

    private void startUdpDiscovery() {
        try {
            try {
                discoveryUdpSocket = new DatagramSocket(null);
                discoveryUdpSocket.setReuseAddress(true);
                discoveryUdpSocket.setBroadcast(true);
                discoveryUdpSocket.setSoTimeout(900);
                discoveryUdpSocket.bind(new InetSocketAddress(DISCOVERY_UDP_PORT));
            } catch (Exception portBusy) {
                discoveryUdpSocket = new DatagramSocket();
                discoveryUdpSocket.setBroadcast(true);
                discoveryUdpSocket.setSoTimeout(900);
            }

            final DatagramSocket sock = discoveryUdpSocket;
            discoveryRecvThread = new Thread(() -> {
                byte[] buf = new byte[1024];
                while (discovering && !Thread.currentThread().isInterrupted()) {
                    try {
                        DatagramPacket packet = new DatagramPacket(buf, buf.length);
                        sock.receive(packet);
                        String text = new String(packet.getData(), packet.getOffset(), packet.getLength(), StandardCharsets.UTF_8).trim();
                        if (!text.startsWith("{")) continue;
                        JSONObject json = new JSONObject(text);
                        if (!"koboi".equals(json.optString("app"))) continue;

                        String sourceIp = packet.getAddress() != null ? packet.getAddress().getHostAddress() : "";
                        String ip = !sourceIp.isEmpty() ? sourceIp : json.optString("ip", "");
                        int port = json.optInt("port", DEFAULT_PORT);
                        String roomCode = json.optString("roomCode", "");
                        String hostName = json.optString("hostName", "Host LAN");

                        if (!ip.isEmpty() && !roomCode.isEmpty()) {
                            emitRoomFound(ip, port, roomCode, hostName, "Koboi-" + roomCode, "udp");
                        }
                    } catch (java.net.SocketTimeoutException ignored) {
                    } catch (Exception ignored) {
                    }
                }
            }, "KoboiLanDiscoverRecv");
            discoveryRecvThread.setDaemon(true);
            discoveryRecvThread.start();

            discoveryProbeThread = new Thread(() -> {
                byte[] probe = DISCOVER_PROBE.getBytes(StandardCharsets.UTF_8);
                while (discovering && !Thread.currentThread().isInterrupted()) {
                    List<InetAddress> targets = collectBroadcastTargets(true);
                    for (InetAddress addr : targets) {
                        try {
                            DatagramPacket p = new DatagramPacket(probe, probe.length, addr, DISCOVERY_UDP_PORT);
                            sock.send(p);
                        } catch (Exception ignored) {
                        }
                    }
                    try {
                        Thread.sleep(950);
                    } catch (InterruptedException e) {
                        break;
                    }
                }
            }, "KoboiLanDiscoverProbe");
            discoveryProbeThread.setDaemon(true);
            discoveryProbeThread.start();
        } catch (Exception ignored) {
        }
    }

    private void emitRoomFound(String ip, int port, String roomCode, String hostName, String serviceName, String source) {
        JSObject ev = new JSObject();
        ev.put("ip", ip);
        ev.put("port", port);
        ev.put("roomCode", roomCode);
        ev.put("hostName", hostName);
        ev.put("serviceName", serviceName);
        ev.put("source", source);
        notifyListeners("lanRoomFound", ev);
    }

    private String extractAttribute(NsdServiceInfo info, String key) {
        Map<String, byte[]> attrs = info.getAttributes();
        if (attrs == null || !attrs.containsKey(key) || attrs.get(key) == null) return "";
        return new String(attrs.get(key), StandardCharsets.UTF_8).trim();
    }

    private void stopHostInternal() {
        hosting = false;
        if (nsdManager != null && registrationListener != null) {
            try {
                nsdManager.unregisterService(registrationListener);
            } catch (Exception ignored) {
            }
            registrationListener = null;
        }
        if (hostUdpSocket != null) {
            try {
                hostUdpSocket.close();
            } catch (Exception ignored) {
            }
            hostUdpSocket = null;
        }
        if (hostUdpThread != null) {
            hostUdpThread.interrupt();
            hostUdpThread = null;
        }
        if (server != null) {
            server.stop();
            server = null;
        }
    }

    private void stopDiscoveryInternal() {
        discovering = false;
        resolveQueue.clear();
        resolvingNsd.set(false);
        if (nsdManager != null && discoveryListener != null) {
            try {
                nsdManager.stopServiceDiscovery(discoveryListener);
            } catch (Exception ignored) {
            }
            discoveryListener = null;
        }
        if (discoveryUdpSocket != null) {
            try {
                discoveryUdpSocket.close();
            } catch (Exception ignored) {
            }
            discoveryUdpSocket = null;
        }
        if (discoveryRecvThread != null) {
            discoveryRecvThread.interrupt();
            discoveryRecvThread = null;
        }
        if (discoveryProbeThread != null) {
            discoveryProbeThread.interrupt();
            discoveryProbeThread = null;
        }
    }

    private void acquireNetworkLocks() {
        WifiManager wm = (WifiManager) getContext().getApplicationContext().getSystemService(Context.WIFI_SERVICE);
        if (wm == null) return;

        if (wifiLock == null) {
            int mode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                ? WifiManager.WIFI_MODE_FULL_LOW_LATENCY
                : WifiManager.WIFI_MODE_FULL_HIGH_PERF;
            wifiLock = wm.createWifiLock(mode, "KoboiLanWifiLock");
            wifiLock.setReferenceCounted(false);
        }
        if (!wifiLock.isHeld()) {
            try {
                wifiLock.acquire();
            } catch (Exception ignored) {
            }
        }

        if (multicastLock == null) {
            multicastLock = wm.createMulticastLock("KoboiLanMulticastLock");
            multicastLock.setReferenceCounted(false);
        }
        if (!multicastLock.isHeld()) {
            try {
                multicastLock.acquire();
            } catch (Exception ignored) {
            }
        }
    }

    private void releaseNetworkLocks() {
        if (multicastLock != null && multicastLock.isHeld()) {
            try {
                multicastLock.release();
            } catch (Exception ignored) {
            }
        }
        if (wifiLock != null && wifiLock.isHeld()) {
            try {
                wifiLock.release();
            } catch (Exception ignored) {
            }
        }
    }

    private List<InterfaceInfo> getLanInterfaces() {
        List<InterfaceInfo> list = new ArrayList<>();
        try {
            Enumeration<NetworkInterface> ifaces = NetworkInterface.getNetworkInterfaces();
            if (ifaces == null) return list;
            for (NetworkInterface nif : Collections.list(ifaces)) {
                if (!nif.isUp() || nif.isLoopback()) continue;
                String name = nif.getName().toLowerCase();
                if (name.contains("rmnet") || name.contains("ccmni") || name.contains("tun") || name.contains("dummy")) {
                    continue;
                }
                int priority = (name.contains("wlan") || name.contains("ap") || name.contains("swlan") || name.contains("softap") || name.contains("wifi"))
                    ? 10
                    : 5;

                for (InterfaceAddress ia : nif.getInterfaceAddresses()) {
                    InetAddress addr = ia.getAddress();
                    if (!(addr instanceof Inet4Address) || addr.isLoopbackAddress()) continue;
                    String ip = addr.getHostAddress();
                    if (ip == null) continue;
                    if (!addr.isSiteLocalAddress()) priority = Math.min(priority, 1);

                    String bcast = ia.getBroadcast() != null ? ia.getBroadcast().getHostAddress() : null;
                    String gwGuess = null;
                    String[] octets = ip.split("\\.");
                    if (octets.length == 4) {
                        gwGuess = octets[0] + "." + octets[1] + "." + octets[2] + ".1";
                    }
                    list.add(new InterfaceInfo(ip, bcast, gwGuess, priority));
                }
            }
        } catch (Exception ignored) {
        }
        list.sort((a, b) -> Integer.compare(b.priority, a.priority));
        return list;
    }

    private List<InetAddress> collectBroadcastTargets(boolean includeGatewayGuesses) {
        List<InetAddress> targets = new ArrayList<>();
        try {
            targets.add(InetAddress.getByName("255.255.255.255"));
        } catch (Exception ignored) {
        }
        for (InterfaceInfo info : getLanInterfaces()) {
            if (info.broadcast != null) {
                addTargetUnique(targets, info.broadcast);
            }
            if (includeGatewayGuesses && info.gatewayGuess != null && !info.gatewayGuess.equals(info.ip)) {
                addTargetUnique(targets, info.gatewayGuess);
            }
        }
        if (includeGatewayGuesses) {
            addTargetUnique(targets, "192.168.43.1");
            addTargetUnique(targets, "192.168.137.1");
        }
        return targets;
    }

    private void addTargetUnique(List<InetAddress> targets, String ip) {
        try {
            InetAddress addr = InetAddress.getByName(ip);
            if (!targets.contains(addr)) targets.add(addr);
        } catch (Exception ignored) {
        }
    }

    private String getPrimaryIp(String matchingRemoteIp) {
        List<InterfaceInfo> infos = getLanInterfaces();
        if (infos.isEmpty()) return null;
        if (matchingRemoteIp != null) {
            int lastDot = matchingRemoteIp.lastIndexOf('.');
            if (lastDot > 0) {
                String prefix = matchingRemoteIp.substring(0, lastDot + 1);
                for (InterfaceInfo info : infos) {
                    if (info.ip.startsWith(prefix)) return info.ip;
                }
            }
        }
        return infos.get(0).ip;
    }

    private JSObject buildNetworkInfoPayload() {
        List<InterfaceInfo> infos = getLanInterfaces();
        JSArray ips = new JSArray();
        for (InterfaceInfo info : infos) {
            ips.put(info.ip);
        }
        JSObject obj = new JSObject();
        obj.put("ips", ips);
        obj.put("primaryIp", infos.isEmpty() ? "" : infos.get(0).ip);
        obj.put("hostName", Build.MODEL != null ? Build.MODEL : "Android");
        return obj;
    }
}
