# Xmas Games

LAN party games. Design: docs/DESIGN.md. Games, host controls and how to play: docs/GAMES-AND-HOW-TO.md.

Build and run (17 games, English and Tagalog questions, shuffled or fixed order, host can switch games off and pause; see docs/GAMES-AND-HOW-TO.md):

    cd web && bun install && bun run build && cd ..
    cargo run --release

Env: XMAS_SSID, XMAS_WIFI_PASS (shown in the Wi-Fi QR), XMAS_PIN (host PIN, random if unset),
XMAS_TITLE (event name on the TV and browser tab, default Party Games), XMAS_PORT (default 8080), XMAS_MAX_PLAYERS (default 90), XMAS_HOST (LAN IP; leave unset to follow the laptop's current address, re-read on every request).

Pages: /tv (audience TV), /host (controls, needs PIN), / (players).
Load test: bun tools/bots.ts 90 127.0.0.1:8080 <PIN>
