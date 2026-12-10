# QA report: XMAS Party Games

Build under test: `main` at `c9cea22`. Everything below was run on one Mac (headless Chromium via Playwright, release binary, localhost). Nothing was tested on a real TV, iOS Safari or Android Chrome.

## Verdict: GO for a LAN party, with the risks listed at the end

All automated checks pass. The remaining risks are things nobody has yet seen or heard on real hardware.

## Test results (final run)

| Suite | Result |
|---|---|
| Rust unit and state tests (`cargo test`) | 32 passed |
| Playwright e2e (`web/e2e`, 16 spec files) | 109 passed, 1 flaky (perf, passed on retry), 0 failed |
| Load: `tools/bots.ts`, 24 phones, all 17 games, 34 rounds, wheel on | Completed. Pick to ack latency p50 102 ms, p99 200 ms (server batches on a 200 ms tick) |
| Server after the load run | 8.0 MB RSS, 11 open file descriptors, 0% CPU |
| `cargo audit` | No vulnerabilities. 3 warnings: serde 1.0.229 is yanked |
| `bun audit` | No vulnerabilities (83 packages) |

## Test case matrix

| ID | Scenario | Spec | Result |
|---|---|---|---|
| T-01 | 1 host, 1 TV, 4 phones: full game, TV leaderboard equals every phone, winner shown | `10-resilience` | Pass |
| T-02 | TV refresh mid-round keeps round and locked-in count | `10-resilience` | Pass |
| T-03 | TV loses its socket: banner shows, then clears on reconnect | `10-resilience` | Pass |
| T-04 | Host refresh mid-game keeps control without the PIN | `10-resilience` | Pass |
| T-05 | Host disconnects: round ends by itself, new host session continues | `10-resilience` | Pass |
| T-06 | Late joiner mid-game can pick and is counted | `10-resilience` | Pass |
| T-07 | Unknown paths never show a stack trace | `10-resilience` | Pass |
| T-08 | Duplicate names, invalid input, max players, bad picks | `01`, `03` | Pass |
| T-09 | Player or stranger sends every host command (incl. wheel, end) | `03-security` | Pass |
| T-10 | XSS in names and answers, CSP violations counted | `03-security` | Pass |
| T-11 | Wrong PIN lockout is per client IP | `99-lockout`, Rust | Pass |
| T-12 | Wheel: pointer ends on the chosen game for 2 to 17 segments | `13-wheel` | Pass |
| T-13 | Wheel: sound plan has ticks, riser, 7 clock ticks, landing hit | `13-wheel` | Pass |
| T-14 | Wheel: TV spins, phones wait, rules screen shows the landed game | `13-wheel` | Pass |
| T-15 | Wheel: host skip, TV refresh mid-spin, wheel off | `13-wheel` | Pass |
| T-16 | Players cannot act during the wheel | Rust | Pass |
| T-17 | TV at 1280x720, 1920x1080, 3840x2160: no scroll, footer on screen | `11-viewports` | Pass |
| T-18 | Tablet and phone widths: no sideways scroll, tap targets at least 38 px | `11-viewports` | Pass |
| T-19 | Host landscape on 4 phone sizes: controls reachable, 17 games listed | `07` | Pass |
| T-20 | Visual regression of `/tv` and `/host` (5 baselines, macOS Chromium only) | `12-visual` | Pass |
| T-21 | axe-core WCAG 2.1 A and AA on TV, host, phone, in 12 states | `14-a11y` | Pass |
| T-22 | Host keyboard: Tab reaches all controls with a focus ring, Esc closes the dialog | `14-a11y` | Pass |
| T-23 | Reduced motion: wheel does not turn, no looping animation | `14-a11y` | Pass |
| T-24 | TV frame pacing at 6x CPU throttle | `04-perf` | Flaky, see B-06 |

## Bug log

| ID | Severity | Bug | Root cause | Fix commit |
|---|---|---|---|---|
| B-01 | High | A removed player's old socket could panic the room task | Message from a socket whose player was already removed reached room code that assumed the player exists (see test `stale_socket_of_a_removed_player_cannot_panic_the_room`) | `fa5d159` |
| B-02 | High | Cross-origin page could open a WebSocket to the server | No Origin check, no security headers | `9a782cb` |
| B-03 | High | A guest could lock the host out of the PIN | Lockout counted per room, not per client | `de6f724` |
| B-04 | Medium | A Ping erased a pending update | `dirty = false` after every message | `b21cf3e` |
| B-05 | Medium | Slow phone could grow server memory; no hello timeout; no message rate limit; PIN compare not constant-time | Unbounded queues and missing limits | `91711ae` |
| B-06 | Low | Perf specs fail 1 to 3 of 4 runs on this laptop | Median 50 ms limit sits on the measured value. The commit before the wheel fails the same way (3 A/B runs) | `41023ce` (2 retries) |
| B-07 | Medium | Game tile accessible name did not contain its visible text (axe `label-content-name-mismatch`, WCAG 2.5.3) | `aria-label` text differed from the visible text | `0e1cd7f` |
| B-08 | Medium | Wheel pointer covered the landed game's own label | Pointer overlapped the rim | Wheel commit `c872ed7` (found in screenshots, fixed before commit) |
| B-09 | Low | Flood from one phone disconnected it (Tap Race) | Rate limit used `break` | `521c9f6` |

## Security summary

Fixed: B-01 to B-05 above. Checked and clean: host actions from players or strangers, XSS in names, answers and reactions, message size (1 KB), name length (16), secrets in git (`.env` ignored, only `.env.example` tracked), dependency audits, error pages.

New wheel surface (read from source, plus tests): the server picks the game, clients only animate it. The snapshot sends the wheel list sorted, so the play order is not revealed. Players cannot send Pick, Tap, React or Kick during a spin, and cannot send `wheel` or `end` at all. No new inputs from players were added.

Accepted by design for a LAN party: plain HTTP and WS (no TLS), PIN kept in `sessionStorage`, one room per server, no accounts.

Not done: the full multi-agent `security-audit` workflow (six phases, written artifacts) was not run. This was a focused source review plus tests.

## Performance

| Measure | Result |
|---|---|
| 24 phones, latency | p50 102 ms, p99 200 ms |
| Server memory after 3 minutes at 24 phones | 8.0 MB |
| TV frame pacing at 6x CPU throttle, headless, no GPU | Median 17 to 50 ms, max 67 to 117 ms. Worst case is pessimistic by design |
| Lighthouse | Not run. No Lighthouse in this environment |
| 90 players, long session memory leak | Not run this session. `tools/soak.ts` exists for it |

## Accessibility

axe-core found no WCAG 2.1 A or AA violations in the 12 scanned states after B-07 was fixed. Contrast of the host and TV text was computed earlier (body at least 4.68:1). The wheel is conveyed through a status line naming the current and landed game, so it is not color-only. Reduced motion is honored for snow, wheel, confetti and sound.

## Remaining risks

1. Sound has not been heard by a person. The offline render peaks at 0.78 (no clipping), and loudness rises from 0.034 to 0.175 over the last 2 seconds. The WAV is at `/var/folders/jv/0l5ck8b152z4cmnng4fphbrr0000gn/T/wheel/wheel.wav`.
2. The TV browser needs one click before it can play sound. The screen says so while the wheel runs.
3. No real TV, iOS Safari or Android Chrome run. Visual baselines are macOS Chromium only.
4. The perf specs are flaky on a loaded machine.
5. Not built: the step-by-step setup wizard, inline validation, save and resume (skipped by agreement: one room per server).
6. Untracked file `docs/TRAILER-SCRIPT.md` is not mine and was left alone.
