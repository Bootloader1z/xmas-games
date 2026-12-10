# Xmas Games: LAN party game system (design, v0.1)

Status: draft for approval. No code exists yet.

## Intent
Kahoot-style party games that run on one laptop and one Wi-Fi access point, with no internet.
A TV shows the QR codes, the game and the scores. Guests join from their own phones in a browser.
First event: church year-end party. Reusable for New Year and other celebrations.

## Goals
- 50 to 200+ phones in one session.
- Elders, youth and kids can join with no help: scan, tap, play.
- One command to start (`./xmas-games`), one binary to copy. No database, no internet.
- Games are small and swappable. Adding a game must not touch the engine.

## Non-goals (v1)
- Accounts, persistence across restarts, cloud, payments.
- Drawing or free-text games, voice, video.
- A quiz editor UI. Question packs are JSON files edited by hand.

## Stack (my call)
- Server: Rust, axum + tokio, WebSocket. It embeds the built frontend (rust-embed), so a single binary serves everything.
- Frontend: Vue 3 + TypeScript + Vite. bun is the package manager and script runner only.
- Hono is not used. A second JS server next to the Rust one adds nothing.
- State: in memory. The server is authoritative: phones send taps, the server decides results and timestamps each tap on arrival.
- Reconnect: each phone keeps a token in localStorage and rejoins as the same player after a sleep or Wi-Fi drop.

## Screens
- /tv (audience TV): 1. Wi-Fi QR (WIFI:T:WPA;S:...;P:...;;) 2. Game-join QR + short URL 3. Game spectator view 4. Round and final leaderboard.
- /host (your tablet or laptop): start, next, pause, skip, Auto or Manual mode, settings. Protected by a PIN printed in the server console.
- / (player phone): join, edit name and avatar, play, see own score.
- Footer on every screen: "Created by Matthew Laxamana @2026-{current year}". Shows only "2026" while the current year is 2026.

## Flow
Lobby (Wi-Fi QR, then join QR) -> playlist -> game (2 rounds) -> round scores -> next game -> final podium.
- Auto mode: rolls through a shuffled playlist with a 5 second gap and a countdown.
- Game wheel (phase `spin`, 8 s, `SPIN` in src/room.rs and `SPIN_MS` in web/src/wheel.ts must match): the server picks the next game, the snapshot carries the sorted wheel list and the landing game, and the TV animates and synthesizes the sound (web/src/sound.ts, no audio files). Ticks follow the same ease-out curve as the wheel; the last 1.6 s adds a riser, a heartbeat of clock ticks with thumps, a red vignette pulse, and a landing hit. `prefers-reduced-motion` shows the result without the spin or sound.
- Manual mode: host presses Start and Next.
- Playlist can be random, or ordered and filtered in Settings.

## Players
- Random emoji avatar and random two-word name ("Jolly Reindeer"). Editable. Duplicate names get a number suffix.
- Name filter: max 16 characters, trimmed. Names are rendered as text only.
- Eliminated players keep watching, and still vote in vote-type games.

## Scoring
- Correct or surviving: `500 + 500 * (1 - elapsed / time_limit)` points, rounded. Faster is higher.
- Wrong or eliminated: 0 for that round.
- Luck games (coin, color, roulette): the pick time sets the speed part, the server's draw sets correct or wrong.
- Ties on the leaderboard break by total answer time, then by name.

## Games (each 2 rounds)
Requested: Head or Tail, Rock Paper Scissors (vs the house), Primary Colors (Blue, Yellow, Red; icon plus color so it works for color-blind players), Roulette (pick a slot or group).
Added: Tap Race, Countdown Freeze (tap at zero), Red Light Green Light, Majority Rules, Odd One Out, Category Quiz.
Game interface in Rust: `start(ctx)`, `on_input(player, msg)`, `on_tick()`, `results()`. Each game ships a TV view and a phone view as Vue components.

## Categories (Settings > Games > Categories, each toggled on or off, plus "random mix")
Church: Bible Verses, Bible Characters, Bible Highlights.
Celebration: Christmas Trivia, Christmas Carols, New Year Traditions, Noche Buena Food, Family Fun (easy), Kids Easy.
Packs are `packs/<category>.<lang>.json`. Languages: English and Tagalog UI, toggled in Settings.

## Bible text and copyright (I am not a lawyer; verify)
- English: NKJV. Notice to show: "Scripture taken from the New King James Version(R). Copyright (C) 1982 by Thomas Nelson. Used by permission. All rights reserved."
  Gratis use per HarperCollins Christian: up to 500 verses, under 25% of the work's text, not a whole book, cited. Churches may project quotations in worship settings. A party game may not count as a worship setting.
- Tagalog: the correct name is "Magandang Balita Biblia" (MBB), not "Ang Mabuting Balita". The Philippine Bible Society allows up to 500 verses without permission, under half of any book. I saw this on the BibleGateway version page, not on the PBS site. Notice wording: copy from the PBS or BibleGateway page.
- Source files (user-supplied, OSIS XML, in `~/Desktop/Projects/BIBLE XML/`): `NKJV.xml` (31,102 verses) and `mbbtag.xml` (30,566 verses). Both parse cleanly with no empty verses. MBB has about 536 fewer verses than NKJV (different versification), so a verse is used only if both files have it.
- Build rule: do not ship or embed the full XML. A build script `tools/make_bible_pack.py` reads a hand-picked list of references and writes only those verses to `packs/bible.{en,tl}.json`. The script fails if the list exceeds 400 references. Shipping the whole Bible would break both publishers' terms.
- Design rule: at most 400 verses of full text per translation, each with a citation. "Who am I" and highlight questions use references and paraphrase, which keep the count low.
- If the Bible pack grows past that, or the app goes beyond the church event, write to both publishers first.

## Network (the real constraint)
- Ruijie AC1300 Pro (I assume RG-EW1200G PRO). Three Ruijie datasheet snippets in search results list "96 concurrent connections." I could not open the PDF to confirm what that counts.
- 96 is below 200. Plan for one of: (a) 2 to 3 units with the laptop wired in, (b) a ceiling AP rated 200+ clients, (c) cap the session at 90 players until a real-phone test proves more.
- Same SSID on 2.4G and 5G, WPA2, one Wi-Fi QR. Turn off client isolation. Use a /23 DHCP pool if the router allows it.
- Laptop on cable, not Wi-Fi.
- Short name (e.g. `xmas.party`): the Rust server runs a tiny DNS responder and the router's DHCP hands out the laptop as DNS. Not verified for this router. Phones with Private DNS ignore it. Fallback is always the QR plus `http://<laptop-ip>`.
- Guests may need mobile data off, since phones can hop to cellular on a no-internet Wi-Fi.

## Load target and tests
- Bot client that opens 200 WebSockets and plays every game. Target: tap-to-result p99 under 300 ms on the laptop alone. This proves the server, not the Wi-Fi.
- Real test: borrow as many phones as possible on the actual AP before the event.
- Unit tests for scoring and each game's result logic.

## Plan (14 days)
1-3: engine, lobby, reconnect, TV and phone shells, Head or Tail end to end.
4-7: remaining games, scoring, leaderboard, Auto and Manual.
8-10: packs, Settings, Tagalog, name/avatar.
11-12: 200-bot load test, real AP test, DNS test.
13-14: buffer and venue rehearsal.
Cut order if late: Roulette, Red Light Green Light, Tagalog UI.

## Open items for you
1. Decide the AP plan above (more units, a bigger AP, or a 90-player cap).
2. Provide or approve the question content. I will draft packs, and you check the Bible ones.
3. Confirm the host laptop is a Mac (default) so the binary builds here.
