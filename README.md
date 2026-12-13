# Xmas Games

LAN party games for a room full of phones. One laptop runs the server, a TV shows the game, guests join from their phones by QR code. No app and no sign-up. 17 games, English and Tagalog questions, up to 90 players.

## Install

Needs Rust (https://rustup.rs) and Bun (https://bun.sh).

    git clone https://github.com/Bootloader1z/xmas-games.git
    cd xmas-games
    cd web && bun install && bun run build && cd ..
    cargo run --release

Run `cargo run --release` again after every `bun run build`: the web files and question packs are embedded in the binary.

## Use

1. Run the server on a laptop that is on the same Wi-Fi as the guests. The terminal prints three URLs and the host PIN.
2. Open /tv on the TV (full screen). It shows the Wi-Fi QR, then the join QR.
3. Open /host on a tablet or second device and enter the PIN. Pick language, game order and which games are on, then press Start game.
4. Guests scan the QR and open / on their phones.

Pages: /tv (audience TV), /host (controls, needs PIN), / (players).

## Settings

Copy `.env.example` to `.env` in the folder you start the server from. Real environment variables win over the file.

    XMAS_TITLE        event name on the TV and browser tab (default Party Games)
    XMAS_PIN          host PIN, 6 digits (random each start if unset)
    XMAS_SSID         Wi-Fi name shown in the Wi-Fi QR
    XMAS_WIFI_PASS    Wi-Fi password shown in the QR (empty for an open network)
    XMAS_PORT         default 8080
    XMAS_MAX_PLAYERS  default 90
    XMAS_HOST         fixed LAN IP (unset: follows the laptop's current address)

## More

- Games, host controls, how each game plays: docs/GAMES-AND-HOW-TO.md
- Design: docs/DESIGN.md
- Tests: `cargo test`, and `cd web && bunx playwright test` (visual snapshots are macOS only)
- Load test: `bun tools/bots.ts 90 127.0.0.1:8080 <PIN>`

## License

MIT. See LICENSE.
