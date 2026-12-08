package com.koboi.duelcepat;

import android.content.res.AssetManager;
import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.EOFException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Base64;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Lightweight embedded HTTP static server + RFC 6455 WebSocket server for LAN play.
 * Serves the bundled web app from assets/public/ and forwards /ws frames to JS RoomManager.
 */
public class LanHttpWsServer {
    public interface Listener {
        void onClientOpen(String clientId);
        void onClientMessage(String clientId, String message);
        void onClientClose(String clientId);
    }

    private static final String WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
    private static final int MAX_FRAME_BYTES = 16384;

    private final int port;
    private final AssetManager assets;
    private final Listener listener;
    private final ExecutorService executor = Executors.newCachedThreadPool();
    private final ConcurrentHashMap<String, ClientConnection> clients = new ConcurrentHashMap<>();
    private final AtomicInteger nextClientNum = new AtomicInteger(1);

    private volatile boolean running = false;
    private ServerSocket serverSocket;

    private static class ClientConnection {
        final String id;
        final Socket socket;
        final OutputStream out;
        final Object writeLock = new Object();
        volatile boolean open = true;

        ClientConnection(String id, Socket socket, OutputStream out) {
            this.id = id;
            this.socket = socket;
            this.out = out;
        }
    }

    public LanHttpWsServer(int port, AssetManager assets, Listener listener) {
        this.port = port;
        this.assets = assets;
        this.listener = listener;
    }

    public void start() throws IOException {
        if (running) return;
        serverSocket = new ServerSocket();
        serverSocket.setReuseAddress(true);
        serverSocket.bind(new InetSocketAddress("0.0.0.0", port));
        running = true;

        executor.execute(() -> {
            while (running) {
                try {
                    Socket socket = serverSocket.accept();
                    executor.execute(() -> handleSocket(socket));
                } catch (IOException e) {
                    if (running) {
                        // Accept interrupted or transient error
                    }
                }
            }
        });
    }

    public void stop() {
        running = false;
        try {
            if (serverSocket != null) serverSocket.close();
        } catch (IOException ignored) {
        }
        for (ClientConnection conn : clients.values()) {
            closeQuietly(conn.socket);
        }
        clients.clear();
        executor.shutdownNow();
    }

    public boolean sendToClient(String clientId, String text) {
        ClientConnection conn = clients.get(clientId);
        if (conn == null || !conn.open) return false;
        try {
            writeWsFrame(conn, 0x1, text.getBytes(StandardCharsets.UTF_8));
            return true;
        } catch (IOException e) {
            closeQuietly(conn.socket);
            return false;
        }
    }

    public void closeClient(String clientId) {
        ClientConnection conn = clients.remove(clientId);
        if (conn != null) {
            conn.open = false;
            closeQuietly(conn.socket);
        }
    }

    private void handleSocket(Socket socket) {
        try {
            socket.setTcpNoDelay(true);
            socket.setSoTimeout(30000);
            BufferedInputStream in = new BufferedInputStream(socket.getInputStream(), 8192);
            OutputStream out = socket.getOutputStream();

            String requestLine = readAsciiLine(in);
            if (requestLine == null || requestLine.isEmpty()) {
                closeQuietly(socket);
                return;
            }

            Map<String, String> headers = new HashMap<>();
            while (true) {
                String line = readAsciiLine(in);
                if (line == null || line.isEmpty()) break;
                int colon = line.indexOf(':');
                if (colon > 0) {
                    String k = line.substring(0, colon).trim().toLowerCase(Locale.ROOT);
                    String v = line.substring(colon + 1).trim();
                    headers.put(k, v);
                }
            }

            String[] parts = requestLine.split(" ");
            String method = parts.length > 0 ? parts[0] : "GET";
            String rawTarget = parts.length > 1 ? parts[1] : "/";
            int qIdx = rawTarget.indexOf('?');
            String path = qIdx >= 0 ? rawTarget.substring(0, qIdx) : rawTarget;

            String upgrade = headers.getOrDefault("upgrade", "");
            if ("/ws".equals(path) && "websocket".equalsIgnoreCase(upgrade)) {
                handleWebSocket(socket, in, out, headers);
                return;
            }

            if (!"GET".equalsIgnoreCase(method) && !"HEAD".equalsIgnoreCase(method)) {
                writeHttpResponse(out, 405, "text/plain; charset=utf-8", "Method Not Allowed".getBytes(StandardCharsets.UTF_8));
                closeQuietly(socket);
                return;
            }

            if ("/health".equals(path)) {
                byte[] json = ("{\"ok\":true,\"runtime\":\"android-lan\",\"clients\":" + clients.size() + "}").getBytes(StandardCharsets.UTF_8);
                writeHttpResponse(out, 200, "application/json; charset=utf-8", json);
                closeQuietly(socket);
                return;
            }

            serveStaticAsset(out, path);
            closeQuietly(socket);
        } catch (Exception ignored) {
            closeQuietly(socket);
        }
    }

    private void serveStaticAsset(OutputStream out, String rawPath) throws IOException {
        String cleanPath = "/".equals(rawPath) ? "/index.html" : rawPath;
        boolean allowed =
            "/index.html".equals(cleanPath) ||
            "/guide.html".equals(cleanPath) ||
            cleanPath.startsWith("/styles/") ||
            cleanPath.startsWith("/src/") ||
            cleanPath.startsWith("/vendor/");

        if (!allowed || cleanPath.contains("..")) {
            writeHttpResponse(out, 404, "text/plain; charset=utf-8", "Not Found".getBytes(StandardCharsets.UTF_8));
            return;
        }

        String assetPath = "public" + cleanPath;
        try (InputStream is = assets.open(assetPath)) {
            ByteArrayOutputStream buf = new ByteArrayOutputStream();
            byte[] chunk = new byte[8192];
            int n;
            while ((n = is.read(chunk)) != -1) {
                buf.write(chunk, 0, n);
            }
            writeHttpResponse(out, 200, guessMimeType(cleanPath), buf.toByteArray());
        } catch (IOException missing) {
            writeHttpResponse(out, 404, "text/plain; charset=utf-8", "Not Found".getBytes(StandardCharsets.UTF_8));
        }
    }

    private void handleWebSocket(Socket socket, InputStream in, OutputStream out, Map<String, String> headers) {
        String key = headers.get("sec-websocket-key");
        if (key == null || key.isEmpty()) {
            closeQuietly(socket);
            return;
        }

        String clientId = "c" + nextClientNum.getAndIncrement();
        ClientConnection conn = new ClientConnection(clientId, socket, out);
        try {
            socket.setSoTimeout(0); // Long-lived WS connection (heartbeat managed at app level)
            String accept = computeWsAccept(key);
            String handshake =
                "HTTP/1.1 101 Switching Protocols\r\n" +
                "Upgrade: websocket\r\n" +
                "Connection: Upgrade\r\n" +
                "Sec-WebSocket-Accept: " + accept + "\r\n\r\n";
            out.write(handshake.getBytes(StandardCharsets.US_ASCII));
            out.flush();

            clients.put(clientId, conn);
            listener.onClientOpen(clientId);

            ByteArrayOutputStream messageBuffer = new ByteArrayOutputStream();
            while (running && conn.open) {
                int b0 = in.read();
                if (b0 == -1) break;
                int b1 = in.read();
                if (b1 == -1) break;

                boolean fin = (b0 & 0x80) != 0;
                int opcode = b0 & 0x0F;
                boolean masked = (b1 & 0x80) != 0;
                long len = b1 & 0x7F;

                if (len == 126) {
                    int hi = in.read();
                    int lo = in.read();
                    if (hi == -1 || lo == -1) break;
                    len = ((hi & 0xFF) << 8) | (lo & 0xFF);
                } else if (len == 127) {
                    byte[] lenBytes = readExact(in, 8);
                    len = 0;
                    for (int i = 0; i < 8; i++) {
                        len = (len << 8) | (lenBytes[i] & 0xFFL);
                    }
                }

                if (len < 0 || len > MAX_FRAME_BYTES) break;

                byte[] maskKey = masked ? readExact(in, 4) : null;
                byte[] payload = readExact(in, (int) len);
                if (maskKey != null) {
                    for (int i = 0; i < payload.length; i++) {
                        payload[i] = (byte) (payload[i] ^ maskKey[i % 4]);
                    }
                }

                if (opcode == 0x8) { // Close
                    try {
                        writeWsFrame(conn, 0x8, new byte[0]);
                    } catch (IOException ignored) {
                    }
                    break;
                } else if (opcode == 0x9) { // Ping -> Pong
                    writeWsFrame(conn, 0xA, payload);
                } else if (opcode == 0xA) { // Pong
                    // Ignore
                } else if (opcode == 0x1 || opcode == 0x0) { // Text / Continuation
                    messageBuffer.write(payload);
                    if (fin) {
                        String text = new String(messageBuffer.toByteArray(), StandardCharsets.UTF_8);
                        messageBuffer.reset();
                        listener.onClientMessage(clientId, text);
                    }
                }
            }
        } catch (Exception ignored) {
        } finally {
            conn.open = false;
            clients.remove(clientId);
            closeQuietly(socket);
            listener.onClientClose(clientId);
        }
    }

    private void writeWsFrame(ClientConnection conn, int opcode, byte[] payload) throws IOException {
        synchronized (conn.writeLock) {
            if (!conn.open) return;
            ByteArrayOutputStream frame = new ByteArrayOutputStream(payload.length + 10);
            frame.write(0x80 | (opcode & 0x0F));
            int len = payload.length;
            if (len < 126) {
                frame.write(len);
            } else if (len <= 65535) {
                frame.write(126);
                frame.write((len >> 8) & 0xFF);
                frame.write(len & 0xFF);
            } else {
                frame.write(127);
                for (int shift = 56; shift >= 0; shift -= 8) {
                    frame.write((int) ((len >> shift) & 0xFF));
                }
            }
            frame.write(payload);
            conn.out.write(frame.toByteArray());
            conn.out.flush();
        }
    }

    private static String computeWsAccept(String key) throws Exception {
        MessageDigest sha1 = MessageDigest.getInstance("SHA-1");
        byte[] digest = sha1.digest((key + WS_GUID).getBytes(StandardCharsets.US_ASCII));
        return Base64.getEncoder().encodeToString(digest);
    }

    private static void writeHttpResponse(OutputStream out, int status, String contentType, byte[] body) throws IOException {
        String statusText = status == 200 ? "OK" : status == 404 ? "Not Found" : "Error";
        String headers =
            "HTTP/1.1 " + status + " " + statusText + "\r\n" +
            "Content-Type: " + contentType + "\r\n" +
            "Content-Length: " + body.length + "\r\n" +
            "Cache-Control: no-cache\r\n" +
            "Connection: close\r\n\r\n";
        out.write(headers.getBytes(StandardCharsets.US_ASCII));
        out.write(body);
        out.flush();
    }

    private static String guessMimeType(String path) {
        String p = path.toLowerCase(Locale.ROOT);
        if (p.endsWith(".html")) return "text/html; charset=utf-8";
        if (p.endsWith(".js") || p.endsWith(".mjs")) return "application/javascript; charset=utf-8";
        if (p.endsWith(".css")) return "text/css; charset=utf-8";
        if (p.endsWith(".json")) return "application/json; charset=utf-8";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".png")) return "image/png";
        return "application/octet-stream";
    }

    private static String readAsciiLine(InputStream in) throws IOException {
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        int b;
        while ((b = in.read()) != -1) {
            if (b == '\n') break;
            if (b != '\r') buf.write(b);
            if (buf.size() > 8192) throw new IOException("Header line too long");
        }
        if (b == -1 && buf.size() == 0) return null;
        return new String(buf.toByteArray(), StandardCharsets.US_ASCII);
    }

    private static byte[] readExact(InputStream in, int count) throws IOException {
        byte[] data = new byte[count];
        int offset = 0;
        while (offset < count) {
            int read = in.read(data, offset, count - offset);
            if (read == -1) throw new EOFException("Unexpected EOF");
            offset += read;
        }
        return data;
    }

    private static void closeQuietly(Socket s) {
        if (s == null) return;
        try {
            s.close();
        } catch (IOException ignored) {
        }
    }
}
