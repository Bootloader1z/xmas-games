# Party Games: the games and how to run them

Checked against the code (src/room.rs, web/src/games.ts, web/src/views/Host.vue, packs/*.json). "Built" means it exists in the code. "Not built" means it is only in DESIGN.md.

## 1. Run it (host laptop)

    cd web && bun install && bun run build && cd ..
    cargo run --release

Rebuild the Rust binary after every `bun run build`: the web files and the question packs are embedded at compile time.

Settings go in a `.env` file in the folder you start the server from (real environment variables win over the file):

    XMAS_TITLE       event name on the TV and browser tab (default "Party Games", max 40 characters)
    XMAS_PIN         host PIN, exactly 6 digits (random each start if unset)
    XMAS_SSID        Wi-Fi name shown in the Wi-Fi QR
    XMAS_WIFI_PASS   Wi-Fi password shown in the QR (leave empty for an open network)
    XMAS_PORT        default 8080
    XMAS_MAX_PLAYERS default 90
    XMAS_HOST        fixed LAN IP; leave unset and the join link follows the laptop's address

The terminal prints the three URLs. `.env` is in .gitignore. Keep it mode 600.
In dev, `bun run dev --host <ip>` in web/ serves the UI on 5173 and proxies /ws and /api to XMAS_PORT.

Three screens:
- /tv : audience TV. Wi-Fi QR, then the join QR, player chips, the game and the scores.
- /host : your tablet or laptop. Needs the PIN.
- / : player phone.

## 2. Set up the room

1. Laptop on cable, TV on the laptop's second display or HDMI. Open /tv full screen.
2. Phones join the Wi-Fi (scan the Wi-Fi QR or type the password), then scan the second QR or open the URL. Guests may need mobile data off.
3. Open /host on your tablet, enter the PIN.
4. In the lobby the host picks the question language, the game order, which games are on, and which QR the TV shows.
5. Players get a random emoji and name ("Jolly Reindeer"). In the lobby they can tap "Change my picture" (20 pictures) and "Edit name". Names are trimmed to 16 characters, duplicates get a number. A phone that sleeps or drops Wi-Fi rejoins as the same player.
6. Cap: 90 players by default. The 91st sees "full".

## 3. Host controls

Lobby only:
- Questions in: English or Tagalog (tap to switch). Applies to every quiz and to Majority Rules.
- Game order: tap to cycle Shuffled + wheel (default), Fixed, Shuffled (no wheel). With the wheel on, a wheel spins on the TV for 8 seconds before each game that still has two or more games left to choose from. The server has already decided the result; the TV only animates it. Click the TV page once so the browser allows sound. The host can press "Skip the wheel".
- Games in this session: all 17 games, each On or Off. The last game left on cannot be switched off.
- TV shows: Wi-Fi QR or Game QR.

Any time:
- Start game (lobby): opens the first rules screen. Disabled with 0 players.
- Main button changes with the phase: "Skip the wheel" (while it spins), "Start this game" (rules screen), "End round now" (during the round), "Skip the animation" (during a draw), "Next" (after the reveal).
- Pause / Resume: freezes the clock for everyone. The TV and phones show "Paused. Back in a moment." Taps and picks are ignored while paused, and every deadline moves later by the time you were paused, so nobody loses time. Pressing Next, Skip or Reset also resumes.
- Skip game: jumps to the next game's rules screen, or to the final after the last game.
- Mode: AUTO rolls on its own (rules 6 s, reveal 6 s). MANUAL waits for you to press the button each time.
- Reset game: asks to confirm, sets everyone to 0, removes players who are no longer connected, returns to the lobby.
- Wrong PIN 5 times locks host login for 30 seconds.

## 4. How one game plays

Every game has 2 rounds and the same flow:
1. Rules screen: title and one rule line on TV and phones (6 s in Auto).
2. Round: players tap. 10 s for most games, 12 s for Red Light Green Light, 8 s for Countdown Freeze, 15 s for quizzes. A pick can't be changed once tapped. The round runs its full timer unless you press "End round now".
3. Draw (Head or Tail, Rock Paper Scissors, Primary Colors, Color Roulette only): coin, hands or wheel animation, 3.2 s.
4. Reveal: the result, who scored, the top 10 on the TV (6 s in Auto).
5. After round 2, the next game starts. After the last game: final scores and podium.

Scoring (0 to 1000 per round):
- Correct pick: 500 + 500 x (time left / time limit). Faster is higher.
- Wrong or no pick: 0.
- Rock Paper Scissors tie with the house: 250 flat.
- Color Roulette: a correct Red or Black scores like any pick. A correct Green (2 of 12 slots) scores a flat 1000.
- Tap Race and Red Light Green Light: 1000 x your taps / the best player's taps. Players who are out score 0.
- Countdown Freeze: 1000 for tapping exactly at 6.0 s, falling to 0 at 3 s away (early or late).
- Leaderboard ties break by total answer time, then name.

## 5. The games (17 built)

| Game | How to play | Phone shows | Time |
|---|---|---|---|
| Head or Tail? | Pick a side. If the coin lands there, you score. | HEAD, TAIL | 10 s |
| Rock Paper Scissors | Beat the house. Paper beats rock, rock beats scissors, scissors beats paper. Tie = 250. | ROCK, PAPER, SCISSORS | 10 s |
| Primary Colors | Pick a color. If the wheel stops on it, you score. | BLUE, YELLOW, RED | 10 s |
| Color Roulette | Pick Red, Black or Green. The wheel has 12 slots: 5 red, 5 black, 2 green. Green pays 1000. | RED, BLACK, GREEN | 10 s |
| Majority Rules | Pick the answer you think most players will pick. A tied vote picks one tied answer at random. | A, B | 10 s |
| Tap Race | Tap the big button as fast as you can. The server counts at most 20 taps a second per player. The TV shows the top 5 live. | One big TAP button | 10 s |
| Red Light, Green Light | Tap on GREEN, freeze on RED. A tap on red puts you out for the round. The light flips at random: green 1.5 to 3 s, red 1.2 to 2.2 s. A tap in the first 0.5 s of red is ignored, so Wi-Fi lag never puts someone out unfairly. | Big button: green GO with a count, red STOP with a square, OUT | 12 s |
| Countdown Freeze | Watch the clock. It hides halfway down. Tap when you think it reaches zero. | A clock and a button | 8 s |
| Odd One Out | Four pictures, tap the one that does not belong. | A to D | 15 s |
| Christmas Trivia | Read the question, tap the right answer. | A to D | 15 s |
| Christmas Carols | same | A to D | 15 s |
| New Year Quiz | same | A to D | 15 s |
| Noche Buena Quiz | same | A to D | 15 s |
| Family Fun | same | A to D | 15 s |
| Kids Easy | same | A to D | 15 s |
| Bible Quiz | same, shows the verse reference after the answer | A to D | 15 s |
| Name the Verse | A verse is shown. Tap the book and verse it comes from. | A to D | 15 s |

Round 2 of a quiz never repeats round 1's question. Color-blind safe: every color game also uses a shape (circle, square, triangle), and Red Light Green Light uses a different icon and word for each state.

Question packs (packs/NAME.en.json and NAME.tl.json, edit by hand, then rebuild). English / Tagalog counts:

    Christmas 15/15, Carols 9/10, New Year 8/8, Noche Buena 9/7, Family 10/10, Kids 10/10,
    Bible 10/10, Name the Verse 24/21, Odd One Out 8/8, Majority 8/8

A pack file is a JSON list of {"q": "...", "a": ["A", "B", "C", "D"], "c": index of the right answer, "r": optional reference}. The test `packs_are_valid` fails the build if a pack is broken, has fewer than 2 questions, or has an answer index out of range.

A full run of all 17 games in Auto is about 12.7 minutes (sum of the timers in room.rs, not timed live). Switch games off for a shorter session.

## 6. Bible text

- Name the Verse uses full verse text. It comes from the OSIS XML files in ~/Desktop/Projects/BIBLE XML/ (NKJV.xml and mbbtag.xml, Magandang Balita Biblia) through `python3 tools/make_verses_pack.py "<that folder>"`. Only 24 hand-picked references are copied into packs/verses.*.json. Three long Tagalog verses were skipped for length.
- The TV shows the Scripture notice under Bible Quiz and Name the Verse. The NKJV wording is from DESIGN.md. The Tagalog notice text in web/src/components/Scripture.vue is a placeholder: copy the exact wording from the Philippine Bible Society before the event.
- packs/bible.*.json (Bible Quiz) is 10 hand-written questions per language. They need your review (see the checklist).

## 7. What a guest does

1. Join the Wi-Fi, scan the QR.
2. Read the rule line.
3. Tap before the countdown ends. Faster = more points.
4. Watch the big screen for the result. The phone shows "Correct! +points" and your rank.

## 8. Not built

- Short DNS name (xmas.party). Use the QR or http://<laptop-ip>[:port].
- Category on/off by group. You switch single games on or off instead.
- Tagalog interface text. Only the questions switch language. Buttons and rule lines are English.
- Live language change after the lobby.

## 9. Checks run (localhost, no real phones)

- cargo test: 19 pass, clippy 0 warnings, vue-tsc and the web build clean.
- tools/bots.ts with 100 bots: 90 join, 10 are refused as full. It plays all 17 games to the final screen (34 rounds). Pick-to-confirmation p50 about 108 ms and p99 about 207 ms, which includes the server's 200 ms batch tick.
- Red Light bots: about 1 in 10 taps on red on purpose. In the last run 8 cheaters joined and 8 were put out.
- Not tested: real phones, the real Ruijie AP, more than 90 players, Safari on iPhone.
