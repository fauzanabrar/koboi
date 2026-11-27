# DUEL CEPAT 1v1 — Low-Poly 3D Quick Draw

A 3D Wild West quick-draw duel game built with **Three.js**, **Tailwind CSS**, **Web Audio API**, and a low-latency **Bun WebSocket** 1v1 multiplayer server—with zero frontend build step.

## Running Locally

Using **Bun** (supports both Solo vs Bot and Online 1v1 Multiplayer):

```bash
bun run start
# or with auto-reload during development:
bun run dev
```

Then open `http://localhost:3000` in two browser tabs to test 1v1 multiplayer locally.

---

## Deploying to Oracle Cloud via Coolify

The repository includes a multi-arch `Dockerfile` (`oven/bun:1-alpine`) that runs cleanly on both **Oracle Ampere (ARM64)** and **AMD64** instances behind Coolify's reverse proxy (Traefik/Caddy).

1. **Oracle Cloud Network (VCN Security List / NSG):**
   - Ensure TCP ports **80** and **443** are open (Coolify terminates TLS and upgrades `wss://` automatically; no extra WebSocket port needs to be exposed publicly).
2. **Coolify Application Setup:**
   - Create a new **Application** from your Git repository.
   - Build Pack: **Dockerfile** (default `Dockerfile` at repo root).
   - Port Exposes: **`3000`** (matches `PORT=3000` in `Dockerfile`).
   - Healthcheck Path: **`/health`** (returns `{ ok: true, runtime: "bun", ... }`).
   - Domain: Assign your `https://...` domain so mobile & desktop browsers connect securely over `wss://` (port 443).
3. **Why it stays fast & stable on both Wi-Fi and Cellular Data (4G/5G):**
   - **Same-origin `wss://.../ws`** over port 443 passes cleanly through mobile carrier CGNAT and firewalls.
   - **Zero-compression WebSocket (`perMessageDeflate: false`)** sends tiny shot packets immediately without zlib buffering delay.
   - **Fair local reaction timer:** Reaction speed (`ms`) is measured on the player's screen at `TEMBAK!`, so network ping does not penalize cellular players against Wi-Fi players.
   - **15s server heartbeat + 5s client ping** prevents idle proxy/carrier disconnects and displays live RTT ping (`ms`) in the lobby and HUD.
   - **20-second reconnect grace period:** Switching between Wi-Fi and mobile data automatically rejoins the active room via session token.

---

## Project Structure

```text
koboi/
├── index.html                   # Page layout & UI screen markup
├── package.json                 # Bun start/dev scripts
├── Dockerfile                   # Multi-arch Bun production container for Coolify
├── styles/
│   └── main.css                 # Custom animations, buttons, crosshair & overlays
├── server/
│   ├── index.js                 # Bun.serve() static server, /health & /ws WebSocket server
│   ├── roomManager.js           # 1v1 room lifecycle, reconnect grace & stale cleanup
│   └── protocol.js              # Message parsing, loadout & shot payload validation
└── src/
    ├── main.js                  # App entry point & requestAnimationFrame loop
    ├── config/
    │   └── constants.js         # Items, damage numbers, bot difficulties, timings
    ├── state/
    │   └── gameState.js         # Shared game state, combatant factory, round timers
    ├── audio/
    │   └── soundEngine.js       # Procedural Web Audio API sound effects
    ├── scene/
    │   ├── worldContext.js      # Shared references to scene, camera, renderer & characters
    │   ├── materials.js         # Shared low-poly Three.js material helper
    │   ├── worldScene.js        # Renderer, lighting, resize handling & character spawn
    │   ├── desertArena.js       # Sky, dunes, saloon, fences, cacti, rocks & dust
    │   ├── cowboyModel.js       # Cowboy mesh, armor visuals, hitboxes & pose animations
    │   ├── vfx.js               # Bullets, muzzle flashes, smoke, sparks & floating text
    │   └── cameraController.js  # Orbit, loadout, duel, slow-mo & victory camera
    ├── game/
    │   ├── ballistics.js        # Swept raycast hit check, 3D bullet clash math & curves
    │   ├── combatRules.js       # Pure damage, armor, debuff & deterministic round rules
    │   ├── botAi.js             # Bot loadout & shot targeting by difficulty
    │   ├── slowMoDirector.js    # Cinematic quick-draw, sequential & clash slow-mo engine
    │   └── roundManager.js      # Countdown, draw signal, shot flow, summary & game over
    ├── input/
    │   └── aimController.js     # Holster hold/release input & live crosshair raycast
    ├── network/
    │   └── onlineManager.js     # WebSocket client, auto-reconnect & live RTT ping
    └── ui/
        ├── dom.js               # Screen switcher, toast notifications & center banner
        ├── hud.js               # HP bars, round badge, armor/debuff tags & slow-mo pill
        ├── loadoutUi.js         # Loadout item cards & live 3D armor preview
        └── eventBindings.js     # Button click handlers across all screens
```

## Quick Guide for Common Updates

- **Change item stats, damage, or bot difficulty:** Edit `src/config/constants.js` and `src/game/combatRules.js`.
- **Adjust 3D cowboy look or armor visuals:** Edit `src/scene/cowboyModel.js`.
- **Tune slow-motion timings or camera angles:** Edit `src/game/slowMoDirector.js` and `src/scene/cameraController.js`.
- **Modify UI screens or text:** Edit `index.html` and the matching module under `src/ui/`.
- **Adjust WebSocket room timeouts or validation:** Edit `server/roomManager.js` and `server/protocol.js`.
