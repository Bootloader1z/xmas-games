//! One party room. A single actor owns this struct, so no locks are needed.
//! The server decides every result; phones only send taps.
use crate::names;
use crate::proto::ClientMsg;
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::net::IpAddr;
use std::time::{Duration, Instant};
use tokio::sync::mpsc::Sender;

pub const ROUNDS: u8 = 2;
const PICK: Duration = Duration::from_secs(10);
const QUIZ_PICK: Duration = Duration::from_secs(15);
// Countdown Freeze: players tap when they think the clock reached zero, FREEZE_TARGET_MS after the round starts.
const FREEZE_PICK: Duration = Duration::from_secs(8);
const LIGHT_PICK: Duration = Duration::from_secs(12);
// A tap this soon after the light turns red is ignored, so Wi-Fi lag and the 200 ms tick never eliminate someone unfairly.
const LIGHT_GRACE_MS: u32 = 500;
// Roulette slots 0 to 11 and the color of each: 0 red, 1 black, 2 green. 5 red, 5 black, 2 green.
pub const ROULETTE_COLOR: [u8; 12] = [2, 0, 1, 0, 1, 0, 1, 2, 1, 0, 1, 0];
const FREEZE_TARGET_MS: u32 = 6000;
// Tap Race counts at most 20 taps a second per player, so a script cannot win by flooding.
const MIN_TAP_GAP: Duration = Duration::from_millis(50);
// TOSS must match --toss in web/src/styles.css, or the coin lands before/after the reveal.
const TOSS: Duration = Duration::from_millis(3200);
const REVEAL: Duration = Duration::from_secs(6);
const BETWEEN: Duration = Duration::from_secs(6);
// Game wheel. Must match SPIN_MS in web/src/games.ts: the clients animate the wheel from the time left.
const SPIN: Duration = Duration::from_millis(8000);
const MAX_NAME: usize = 16;
const MAX_PIN_FAILS: u8 = 5;
// Counted per client address: a per-socket counter resets when the browser reconnects, and a room-wide one lets any guest lock the real host out.
const PIN_LOCK: Duration = Duration::from_secs(30);
const TIE_POINTS: u32 = 250;
/// Messages a connection may have waiting. A phone that stops reading loses the overflow instead of growing server memory; the next snapshot is complete anyway.
pub const OUTBOX: usize = 32;
// A socket that never says who it is (tv, host or join) is dropped, so idle connections cannot pile up.
const HELLO_TIMEOUT: Duration = Duration::from_secs(60);
const REACT_GAP: Duration = Duration::from_millis(150);

/// Compares without stopping at the first wrong digit.
fn same_pin(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0u8, |d, (x, y)| d | (x ^ y)) == 0
}

/// 500 for a correct answer, plus up to 500 more for answering faster.
pub fn points(elapsed_ms: u32, limit_ms: u32) -> u32 {
    500 + 500 * (limit_ms - elapsed_ms.min(limit_ms)) / limit_ms
}

/// Every game is "pick one of N, the server draws one of N". Adding a game means adding a row here
/// and a TV/phone view; the engine does not change.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Game {
    HeadTail,
    Rps,
    Colors,
    /// Two answers; you score if you picked what most players picked.
    Majority,
    /// Four-answer quizzes, one per pack in packs/.
    Christmas,
    Family,
    Kids,
    Bible,
    /// Roulette: pick Red, Black or Green; the wheel has 12 slots. Green is rare, so a green win scores a flat 1000.
    Roulette,
    /// Red Light Green Light: tap on green, freeze on red. Tapping on red puts you out for the round.
    Light,
    /// Four emoji, one does not belong.
    Odd,
    Carols,
    NewYear,
    Food,
    /// Name the verse: four references, one is right. Text comes from the packs built by tools/make_bible_pack.py.
    Verses,
    /// Tap as fast as you can; the score is your share of the best tapper's count.
    TapRace,
    /// Tap when you think the hidden clock reaches zero; the score is how close you were.
    Freeze,
}

#[derive(Clone, Copy, PartialEq, Debug)]
enum Outcome {
    Lose,
    Tie,
    Win,
}

/// One question from a pack. `c` is the correct answer index (unused by Majority).
#[derive(Deserialize, Clone)]
struct Question {
    q: String,
    a: Vec<String>,
    #[serde(default)]
    c: u8,
    r: Option<String>,
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Lang {
    En,
    Tl,
}

impl Lang {
    fn id(self) -> &'static str {
        match self {
            Lang::En => "en",
            Lang::Tl => "tl",
        }
    }
}

macro_rules! pack {
    ($lang:expr, $name:literal) => {
        match $lang {
            Lang::En => include_str!(concat!("../packs/", $name, ".en.json")),
            Lang::Tl => include_str!(concat!("../packs/", $name, ".tl.json")),
        }
    };
}

impl Game {
    const ALL: [Game; 17] = [
        Game::HeadTail, Game::Rps, Game::Colors, Game::Roulette, Game::Majority, Game::TapRace, Game::Light, Game::Freeze,
        Game::Odd, Game::Christmas, Game::Carols, Game::NewYear, Game::Food, Game::Family, Game::Kids, Game::Bible, Game::Verses,
    ];

    fn id(self) -> &'static str {
        match self {
            Game::HeadTail => "headtail",
            Game::Rps => "rps",
            Game::Colors => "colors",
            Game::Roulette => "roulette",
            Game::Majority => "majority",
            Game::Christmas => "christmas",
            Game::Family => "family",
            Game::Kids => "kids",
            Game::Bible => "bible",
            Game::TapRace => "taprace",
            Game::Light => "light",
            Game::Freeze => "freeze",
            Game::Odd => "odd",
            Game::Carols => "carols",
            Game::NewYear => "newyear",
            Game::Food => "food",
            Game::Verses => "verses",
        }
    }

    /// Options on the phone.
    fn choices(self) -> u8 {
        match self {
            Game::HeadTail | Game::Majority => 2,
            Game::Rps | Game::Colors | Game::Roulette => 3,
            Game::TapRace | Game::Light | Game::Freeze => 0, // scored from taps, not from a pick
            _ => 4,
        }
    }

    /// Outcomes the server can draw. Roulette has 12 slots but 3 options.
    fn draws(self) -> u8 {
        if self == Game::Roulette { ROULETTE_COLOR.len() as u8 } else { self.choices() }
    }

    /// Question pack, embedded at build time. None for the games without questions.
    fn pack(self, lang: Lang) -> Option<&'static str> {
        Some(match self {
            Game::Majority => pack!(lang, "majority"),
            Game::Christmas => pack!(lang, "christmas"),
            Game::Family => pack!(lang, "family"),
            Game::Kids => pack!(lang, "kids"),
            Game::Bible => pack!(lang, "bible"),
            Game::Odd => pack!(lang, "odd"),
            Game::Carols => pack!(lang, "carols"),
            Game::NewYear => pack!(lang, "newyear"),
            Game::Food => pack!(lang, "food"),
            Game::Verses => pack!(lang, "verses"),
            _ => return None,
        })
    }

    /// Draw games play a coin/hand/wheel animation before the reveal; the others reveal at once.
    fn animated(self) -> bool {
        matches!(self, Game::HeadTail | Game::Rps | Game::Colors | Game::Roulette)
    }

    /// Quizzes need time to read the question.
    fn pick_time(self) -> Duration {
        match self {
            Game::Freeze => FREEZE_PICK,
            Game::Light => LIGHT_PICK,
            Game::Christmas | Game::Family | Game::Kids | Game::Bible | Game::Carols | Game::NewYear | Game::Food | Game::Verses => QUIZ_PICK,
            _ => PICK,
        }
    }

    /// Rps: 0 rock, 1 paper, 2 scissors, and each beats the one before it (paper > rock, scissors > paper, rock > scissors).
    /// Roulette: the pick is a color and the result a slot. Every other game scores a pick equal to the result.
    fn judge(self, pick: u8, result: u8) -> Outcome {
        match self {
            Game::Rps if pick == result => Outcome::Tie,
            Game::Rps if (pick + 3 - result) % 3 == 1 => Outcome::Win,
            Game::Rps => Outcome::Lose,
            Game::Roulette if ROULETTE_COLOR[result as usize] == pick => Outcome::Win,
            Game::Roulette => Outcome::Lose,
            _ if pick == result => Outcome::Win,
            _ => Outcome::Lose,
        }
    }
}

/// The most-picked option. Ties go to a random one of the tied options.
fn majority(counts: &[usize]) -> u8 {
    let max = counts.iter().copied().max().unwrap_or(0);
    let tied: Vec<usize> = (0..counts.len()).filter(|&i| counts[i] == max).collect();
    tied[rand::random_range(0..tied.len())] as u8
}

/// 1000 for tapping exactly on the target, falling to 0 at 3 s away.
fn freeze_points(ms: u32) -> u32 {
    1000 * (3000 - ms.abs_diff(FREEZE_TARGET_MS).min(3000)) / 3000
}

/// Times (ms after the round starts) at which the light flips, starting from green: green 1.5 to 3 s, red 1.2 to 2.2 s.
fn light_schedule() -> Vec<u32> {
    let (mut t, mut green, mut v) = (0u32, true, Vec::new());
    while t < 13_000 {
        t += if green { rand::random_range(1500..3000) } else { rand::random_range(1200..2200) };
        v.push(t);
        green = !green;
    }
    v
}

fn shuffled() -> Vec<Game> {
    let mut v = Game::ALL.to_vec();
    for i in (1..v.len()).rev() {
        v.swap(i, rand::random_range(0..=i));
    }
    v
}

fn clean_name(s: &str) -> Option<String> {
    let joined = s
        .chars()
        .filter(|c| !c.is_control())
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    let out: String = joined.chars().take(MAX_NAME).collect();
    (!out.is_empty()).then_some(out)
}

#[derive(Clone, Copy, PartialEq)]
enum Phase {
    Lobby,
    Pick { round: u8, started: Instant, ends: Instant },
    /// Coin is in the air. Picks are locked and the coin is drawn, but nothing is scored yet.
    Toss { round: u8, until: Instant },
    Reveal { round: u8, until: Option<Instant> },
    /// The game wheel is spinning. `game_idx` already points at the game it will land on; the server decided, the screens only animate.
    Spin { until: Instant },
    /// Break before the next game. `game_idx` already points at the upcoming game.
    Between { until: Option<Instant> },
    Final,
}

#[derive(Clone, Copy, PartialEq)]
enum Role {
    Unknown,
    Tv,
    Host,
    Player(u32),
}

struct Conn {
    tx: Sender<String>,
    role: Role,
    ip: IpAddr,
    since: Instant,
}

struct Player {
    token: String,
    name: String,
    emoji: &'static str,
    conn: Option<u64>,
    score: u32,
    total_ms: u64,
    pick: Option<(u8, u32)>,
    gain: u32,
    correct: Option<bool>,
    tie: bool,
    taps: u32,
    last_tap: Option<Instant>,
    last_react: Option<Instant>,
    out: bool, // Red Light Green Light: tapped on red
}

#[derive(Clone, Copy, PartialEq, Debug)]
enum LightNow {
    Green,
    Red,
    /// Just turned red: taps are ignored, not punished.
    Grace,
}

pub struct Room {
    phase: Phase,
    auto: bool,
    slide: u8,
    playlist: Vec<Game>,
    banned: HashSet<String>, // tokens of kicked players, cleared on Reset
    disabled: HashSet<Game>, // games the host switched off in the lobby
    lang: Lang,
    shuffle: bool,
    wheel: bool, // spin the game wheel before each game (only with a shuffled order)
    schedule: Vec<u32>, // Red Light Green Light: ms after the round start at which the light flips, green first
    light_seen: bool,
    paused: Option<Instant>, // when the host paused; every deadline moves by the pause length on resume
    game_idx: usize,
    result: Option<u8>,
    question: Option<Question>,
    last_q: Option<usize>, // index asked in round 1, so round 2 of the same game asks a different one
    draw_fn: fn(Game) -> u8,
    order_fn: fn() -> Vec<Game>,
    pin_guard: HashMap<IpAddr, (u8, Option<Instant>)>, // failed PINs and lock end, per client address
    pin: String,
    max_players: usize,
    players: HashMap<u32, Player>,
    next_id: u32,
    conns: HashMap<u64, Conn>,
    dirty: bool,
}

impl Room {
    pub fn new(pin: String, max_players: usize) -> Self {
        Room {
            phase: Phase::Lobby,
            auto: true,
            slide: 0,
            playlist: Vec::new(),
            banned: HashSet::new(),
            disabled: HashSet::new(),
            lang: Lang::En,
            shuffle: true,
            wheel: true,
            schedule: Vec::new(),
            light_seen: true,
            paused: None,
            game_idx: 0,
            result: None,
            question: None,
            last_q: None,
            draw_fn: |g| rand::random_range(0..g.draws()),
            order_fn: shuffled,
            pin_guard: HashMap::new(),
            pin,
            max_players,
            players: HashMap::new(),
            next_id: 1,
            conns: HashMap::new(),
            dirty: true,
        }
    }

    #[cfg(test)]
    pub fn connect(&mut self, conn: u64, tx: Sender<String>) {
        self.connect_from(conn, tx, std::net::Ipv4Addr::LOCALHOST.into());
    }

    pub fn connect_from(&mut self, conn: u64, tx: Sender<String>, ip: IpAddr) {
        self.conns.insert(conn, Conn { tx, role: Role::Unknown, ip, since: Instant::now() });
    }

    fn game(&self) -> Game {
        self.playlist.get(self.game_idx).copied().unwrap_or(Game::HeadTail)
    }

    pub fn disconnect(&mut self, conn: u64) {
        self.conns.remove(&conn);
        // A newer connection may already own the player; only clear our own.
        for p in self.players.values_mut() {
            if p.conn == Some(conn) {
                p.conn = None;
            }
        }
        self.dirty = true;
    }

    fn send(&self, conn: u64, v: Value) {
        if let Some(c) = self.conns.get(&conn) {
            let _ = c.tx.try_send(v.to_string());
        }
    }

    pub fn handle(&mut self, now: Instant, conn: u64, msg: ClientMsg) {
        let Some(role) = self.conns.get(&conn).map(|c| c.role) else { return };
        // An ignored message must restore this, not clear it: an earlier message in the same tick may still be waiting to be sent.
        let before = self.dirty;
        self.dirty = true;
        if self.paused.is_some() {
            match (&role, &msg) {
                (Role::Player(_), ClientMsg::Pick { .. } | ClientMsg::Tap) => {
                    self.dirty = before; // the clock is stopped, so a late tap must not count
                    return;
                }
                (Role::Host, ClientMsg::Next | ClientMsg::Skip | ClientMsg::Reset | ClientMsg::End) => self.resume(now),
                _ => {}
            }
        }
        match (role, msg) {
            (_, ClientMsg::Ping) => self.dirty = before,
            (Role::Host, ClientMsg::Pause) => {
                if self.paused.is_some() {
                    self.resume(now);
                } else if matches!(self.phase, Phase::Pick { .. } | Phase::Toss { .. } | Phase::Spin { .. } | Phase::Reveal { until: Some(_), .. } | Phase::Between { until: Some(_) }) {
                    self.paused = Some(now);
                } else {
                    self.dirty = before;
                }
            }
            (Role::Unknown, ClientMsg::Tv) => self.set_role(conn, Role::Tv),
            (Role::Unknown, ClientMsg::Host { pin }) => {
                let ip = self.conns[&conn].ip;
                let guard = self.pin_guard.entry(ip).or_default();
                if guard.1.is_some_and(|t| now < t) {
                    self.send(conn, json!({"t": "locked"})); // even the right PIN is refused while locked
                } else if same_pin(&pin, &self.pin) {
                    self.pin_guard.remove(&ip);
                    self.set_role(conn, Role::Host);
                } else {
                    guard.0 += 1;
                    if guard.0 >= MAX_PIN_FAILS {
                        *guard = (0, Some(now + PIN_LOCK));
                    }
                    self.send(conn, json!({"t": "badpin"}));
                }
            }
            (Role::Unknown, ClientMsg::Join { token }) => self.join(conn, token),
            (Role::Player(id), ClientMsg::Rename { name }) => {
                if let Some(n) = clean_name(&name) {
                    let n = self.unique_name(n, id);
                    self.players.get_mut(&id).unwrap().name = n;
                }
            }
            (Role::Player(id), ClientMsg::Pick { choice }) => {
                if let Phase::Pick { started, ends, .. } = self.phase {
                    let n = self.game().choices();
                    let p = self.players.get_mut(&id).unwrap();
                    if choice < n && p.pick.is_none() {
                        let limit = (ends - started).as_millis() as u32;
                        let ms = (now.saturating_duration_since(started).as_millis() as u32).min(limit);
                        p.pick = Some((choice, ms));
                    }
                }
            }
            (Role::Player(id), ClientMsg::Tap) => {
                if let Phase::Pick { started, ends, .. } = self.phase {
                    let game = self.game();
                    let ms = (now.saturating_duration_since(started).as_millis() as u32).min((ends - started).as_millis() as u32);
                    let light = self.light_at(ms);
                    let p = self.players.get_mut(&id).unwrap();
                    let spaced = p.last_tap.is_none_or(|t| now.saturating_duration_since(t) >= MIN_TAP_GAP);
                    match (game, light) {
                        (Game::TapRace, _) | (Game::Light, LightNow::Green) if spaced && !p.out => {
                            p.taps += 1;
                            p.last_tap = Some(now);
                            p.pick.get_or_insert((0, ms)); // marks the player as in
                        }
                        (Game::Light, LightNow::Red) if !p.out => {
                            p.out = true;
                            p.pick.get_or_insert((0, ms));
                        }
                        (Game::Freeze, _) if p.pick.is_none() => p.pick = Some((0, ms)),
                        _ => self.dirty = before,
                    }
                } else {
                    self.dirty = before;
                }
            }
            (Role::Player(id), ClientMsg::React { emoji }) => {
                self.dirty = before; // an event for the TV, not a change of state
                let Some(e) = names::reaction(&emoji) else { return };
                let p = self.players.get_mut(&id).unwrap();
                if self.phase != Phase::Lobby || p.last_react.is_some_and(|t| now.saturating_duration_since(t) < REACT_GAP) {
                    return;
                }
                p.last_react = Some(now);
                let msg = json!({"t": "react", "emoji": e, "name": p.name}).to_string();
                for c in self.conns.values().filter(|c| c.role == Role::Tv) {
                    let _ = c.tx.try_send(msg.clone());
                }
            }
            (Role::Host, ClientMsg::Lang { lang }) if self.phase == Phase::Lobby => {
                self.lang = if lang == "tl" { Lang::Tl } else { Lang::En };
            }
            (Role::Host, ClientMsg::Shuffle { on }) if self.phase == Phase::Lobby => self.shuffle = on,
            (Role::Host, ClientMsg::Wheel { on }) if self.phase == Phase::Lobby => self.wheel = on,
            (Role::Player(id), ClientMsg::Avatar { emoji }) => {
                if let Some(e) = names::avatar(&emoji) {
                    self.players.get_mut(&id).unwrap().emoji = e;
                }
            }
            (Role::Host, ClientMsg::Toggle { game }) if self.phase == Phase::Lobby => {
                if let Some(g) = Game::ALL.into_iter().find(|g| g.id() == game) {
                    if self.disabled.contains(&g) {
                        self.disabled.remove(&g);
                    } else if self.disabled.len() + 1 < Game::ALL.len() {
                        self.disabled.insert(g); // the last enabled game cannot be switched off
                    }
                }
            }
            (Role::Host, ClientMsg::Next) => self.advance(now),
            (Role::Host, ClientMsg::Kick { id }) => match self.players.remove(&id) {
                Some(p) => {
                    self.banned.insert(p.token);
                    // Dropping the connection drops its sender, which closes the socket (see socket() in main.rs).
                    self.conns.retain(|_, c| c.role != Role::Player(id));
                }
                None => self.dirty = before,
            },
            (Role::Host, ClientMsg::End) if !matches!(self.phase, Phase::Lobby | Phase::Final) => self.phase = Phase::Final,
            (Role::Host, ClientMsg::Mode { auto }) => {
                self.auto = auto;
                match self.phase {
                    Phase::Reveal { round, .. } => self.phase = Phase::Reveal { round, until: auto.then_some(now + REVEAL) },
                    Phase::Between { .. } => self.phase = Phase::Between { until: auto.then_some(now + BETWEEN) },
                    _ => {}
                }
            }
            (Role::Host, ClientMsg::Skip) if matches!(self.phase, Phase::Pick { .. } | Phase::Toss { .. } | Phase::Reveal { .. }) => {
                self.next_game(now)
            }
            (Role::Host, ClientMsg::Slide { n }) => self.slide = n.min(1),
            (Role::Host, ClientMsg::Reset) => self.reset(),
            _ => self.dirty = before,
        }
    }

    fn set_role(&mut self, conn: u64, role: Role) {
        if let Some(c) = self.conns.get_mut(&conn) {
            c.role = role;
        }
    }

    fn join(&mut self, conn: u64, token: Option<String>) {
        if token.as_ref().is_some_and(|t| self.banned.contains(t)) {
            self.send(conn, json!({"t": "kicked"}));
            return;
        }
        let known = token.and_then(|t| self.players.iter().find(|(_, p)| p.token == t).map(|(id, _)| *id));
        let id = match known {
            Some(id) => id,
            None if self.players.len() >= self.max_players => {
                self.send(conn, json!({"t": "full"}));
                return;
            }
            None => {
                let id = self.next_id;
                self.next_id += 1;
                let (name, emoji) = names::random();
                let name = self.unique_name(name, id);
                let token = format!("{:016x}{:016x}", rand::random::<u64>(), rand::random::<u64>());
                self.players.insert(
                    id,
                    Player { token, name, emoji, conn: None, score: 0, total_ms: 0, pick: None, gain: 0, correct: None, tie: false, taps: 0, last_tap: None, last_react: None, out: false },
                );
                id
            }
        };
        let p = self.players.get_mut(&id).unwrap();
        p.conn = Some(conn);
        let token = p.token.clone();
        self.set_role(conn, Role::Player(id));
        self.send(conn, json!({"t": "joined", "token": token, "avatars": names::avatars(), "reactions": names::REACTIONS}));
    }

    fn unique_name(&self, base: String, me: u32) -> String {
        let taken = |n: &str| self.players.iter().any(|(id, p)| *id != me && p.name.eq_ignore_ascii_case(n));
        let mut name = base.clone();
        let mut k = 2;
        while taken(&name) {
            name = format!("{base} {k}");
            k += 1;
        }
        name
    }

    /// Resumes a paused round: every deadline moves later by the time spent paused, so nobody loses time.
    fn resume(&mut self, now: Instant) {
        let Some(at) = self.paused.take() else { return };
        let d = now.saturating_duration_since(at);
        self.phase = match self.phase {
            Phase::Pick { round, started, ends } => Phase::Pick { round, started: started + d, ends: ends + d },
            Phase::Toss { round, until } => Phase::Toss { round, until: until + d },
            Phase::Spin { until } => Phase::Spin { until: until + d },
            Phase::Reveal { round, until } => Phase::Reveal { round, until: until.map(|u| u + d) },
            Phase::Between { until } => Phase::Between { until: until.map(|u| u + d) },
            other => other,
        };
    }

    fn light_green(&self, ms: u32) -> bool {
        self.schedule.iter().filter(|&&t| t <= ms).count() % 2 == 0
    }

    fn light_at(&self, ms: u32) -> LightNow {
        let n = self.schedule.iter().filter(|&&t| t <= ms).count();
        if n % 2 == 0 {
            LightNow::Green
        } else if ms - self.schedule[n - 1] < LIGHT_GRACE_MS {
            LightNow::Grace
        } else {
            LightNow::Red
        }
    }

    fn advance(&mut self, now: Instant) {
        match self.phase {
            Phase::Lobby if !self.players.is_empty() => {
                // Every game, including the first, opens with its rules screen.
                let order = if self.shuffle { (self.order_fn)() } else { Game::ALL.to_vec() };
                let list: Vec<Game> = order.into_iter().filter(|g| !self.disabled.contains(g)).collect();
                if list.is_empty() {
                    return;
                }
                self.playlist = list;
                self.game_idx = 0;
                self.open_game(now);
            }
            Phase::Spin { .. } => self.phase = Phase::Between { until: self.auto.then_some(now + BETWEEN) },
            Phase::Pick { .. } => self.end_pick(now),
            Phase::Toss { .. } => self.settle(now),
            Phase::Reveal { round, .. } if round + 1 < ROUNDS => self.start_round(round + 1, now),
            Phase::Reveal { .. } => self.next_game(now),
            Phase::Between { .. } => self.start_round(0, now),
            _ => {}
        }
    }

    /// The next game is `playlist[game_idx]`. With the wheel on and at least two games still to choose from, the wheel spins first; otherwise it goes straight to the rules screen.
    fn open_game(&mut self, now: Instant) {
        let left = self.playlist.len() - self.game_idx;
        self.phase = if self.wheel && self.shuffle && left >= 2 {
            Phase::Spin { until: now + SPIN }
        } else {
            Phase::Between { until: self.auto.then_some(now + BETWEEN) }
        };
    }

    /// Ends the current game (finished or skipped): a break before the next one, or the final.
    fn next_game(&mut self, now: Instant) {
        if self.game_idx + 1 < self.playlist.len() {
            self.game_idx += 1;
            self.open_game(now);
        } else {
            self.phase = Phase::Final;
        }
    }

    fn start_round(&mut self, round: u8, now: Instant) {
        for p in self.players.values_mut() {
            p.pick = None;
            p.gain = 0;
            p.correct = None;
            p.tie = false;
            p.taps = 0;
            p.last_tap = None;
            p.out = false;
        }
        self.result = None;
        self.schedule = if self.game() == Game::Light { light_schedule() } else { Vec::new() };
        self.light_seen = true;
        self.question = self.game().pack(self.lang).map(|p| {
            let qs: Vec<Question> = serde_json::from_str(p).expect("pack must be valid JSON (see the packs test)");
            // Round 2 never repeats round 1's question, unless the pack has only one.
            let i = loop {
                let i = rand::random_range(0..qs.len());
                if round == 0 || self.last_q != Some(i) || qs.len() < 2 {
                    break i;
                }
            };
            self.last_q = Some(i);
            qs[i].clone()
        });
        self.phase = Phase::Pick { round, started: now, ends: now + self.game().pick_time() };
    }

    fn end_pick(&mut self, now: Instant) {
        let Phase::Pick { round, .. } = self.phase else { return };
        let game = self.game();
        self.result = Some(match &self.question {
            Some(q) if game != Game::Majority => q.c,
            Some(_) => majority(&self.tally()),
            None if game.choices() == 0 => 0, // no draw: scored from taps
            None => (self.draw_fn)(game),
        });
        // Only the draw games animate; the rest settle at once.
        let until = if game.animated() { now + TOSS } else { now };
        self.phase = Phase::Toss { round, until };
        if !game.animated() {
            self.settle(now);
        }
    }

    /// How many players picked each option of the current game.
    fn tally(&self) -> Vec<usize> {
        let n = |c| self.players.values().filter(|p| matches!(p.pick, Some((x, _)) if x == c)).count();
        (0..self.game().choices()).map(n).collect()
    }

    /// Scores the round once the draw animation has finished.
    fn settle(&mut self, now: Instant) {
        let Phase::Toss { round, .. } = self.phase else { return };
        let Some(result) = self.result else { return };
        let game = self.game();
        let limit = game.pick_time().as_millis() as u32;
        let max_taps = self.players.values().filter(|p| !p.out).map(|p| p.taps).max().unwrap_or(0);
        for p in self.players.values_mut() {
            let outcome = p.pick.map(|(c, _)| game.judge(c, result));
            (p.gain, p.correct, p.tie) = match game {
                Game::TapRace | Game::Light => {
                    let g = if p.out { 0 } else { (1000 * p.taps).checked_div(max_taps).unwrap_or(0) };
                    (g, Some(g >= 500), false)
                }
                Game::Freeze => {
                    let g = p.pick.map_or(0, |(_, ms)| freeze_points(ms));
                    (g, Some(g >= 700), false)
                }
                _ => {
                    let g = match (outcome, p.pick) {
                        (Some(Outcome::Win), Some((2, _))) if game == Game::Roulette => 1000, // green is rare
                        (Some(Outcome::Win), Some((_, ms))) => points(ms, limit),
                        (Some(Outcome::Tie), _) => TIE_POINTS,
                        _ => 0,
                    };
                    (g, Some(outcome == Some(Outcome::Win)), outcome == Some(Outcome::Tie))
                }
            };
            p.score += p.gain;
            p.total_ms += p.pick.map_or(limit as u64, |(_, ms)| ms as u64);
        }
        let until = self.auto.then_some(now + REVEAL);
        self.phase = Phase::Reveal { round, until };
    }

    fn reset(&mut self) {
        self.paused = None;
        self.phase = Phase::Lobby;
        self.banned.clear();
        self.result = None;
        self.question = None;
        self.last_q = None;
        self.playlist.clear();
        self.game_idx = 0;
        // Players who left keep their slot for reconnects during a game; a new game frees them.
        self.players.retain(|_, p| p.conn.is_some());
        // A socket that was replaced by a newer one for the same token still says Player(id). Without this, flush() and handle() index a removed player and panic the room task.
        let players = &self.players;
        for c in self.conns.values_mut() {
            if matches!(c.role, Role::Player(id) if !players.contains_key(&id)) {
                c.role = Role::Unknown;
            }
        }
        for p in self.players.values_mut() {
            p.score = 0;
            p.total_ms = 0;
            p.pick = None;
            p.gain = 0;
            p.correct = None;
            p.tie = false;
            p.taps = 0;
            p.last_tap = None;
            p.out = false;
        }
    }

    /// Called every 200 ms: advances timers, then sends one coalesced snapshot if anything changed.
    pub fn tick(&mut self, now: Instant) {
        self.conns.retain(|_, c| c.role != Role::Unknown || now.saturating_duration_since(c.since) < HELLO_TIMEOUT);
        if self.paused.is_some() {
            self.flush(now);
            return;
        }
        match self.phase {
            // The round always runs the full timer, even when everyone has already picked.
            Phase::Pick { ends, .. } if now >= ends => {
                self.end_pick(now);
                self.dirty = true;
            }
            Phase::Pick { started, .. } if self.game() == Game::Light => {
                let green = self.light_green(now.saturating_duration_since(started).as_millis() as u32);
                if green != self.light_seen {
                    self.light_seen = green;
                    self.dirty = true;
                }
            }
            Phase::Spin { until } if now >= until => {
                self.phase = Phase::Between { until: self.auto.then_some(now + BETWEEN) };
                self.dirty = true;
            }
            Phase::Toss { until, .. } if now >= until => {
                self.settle(now);
                self.dirty = true;
            }
            Phase::Reveal { until: Some(u), .. } | Phase::Between { until: Some(u) } if now >= u => {
                self.advance(now);
                self.dirty = true;
            }
            _ => {}
        }
        self.flush(now);
    }

    fn order(&self) -> Vec<u32> {
        let mut ids: Vec<u32> = self.players.keys().copied().collect();
        ids.sort_by(|a, b| {
            let (x, y) = (&self.players[a], &self.players[b]);
            y.score.cmp(&x.score).then(x.total_ms.cmp(&y.total_ms)).then(x.name.cmp(&y.name))
        });
        ids
    }

    fn common(&self, now: Instant) -> Value {
        let now = self.paused.unwrap_or(now); // a paused room shows the moment it stopped
        let (phase, round, left) = match self.phase {
            Phase::Lobby => ("lobby", 0, None),
            Phase::Pick { round, ends, .. } => ("pick", round + 1, Some(ends.saturating_duration_since(now))),
            Phase::Toss { round, until } => ("toss", round + 1, Some(until.saturating_duration_since(now))),
            Phase::Reveal { round, until } => ("reveal", round + 1, until.map(|u| u.saturating_duration_since(now))),
            Phase::Spin { until } => ("spin", 0, Some(until.saturating_duration_since(now))),
            Phase::Between { until } => ("between", 0, until.map(|u| u.saturating_duration_since(now))),
            Phase::Final => ("final", ROUNDS, None),
        };
        let mut v = json!({
            "t": "state", "phase": phase, "round": round, "rounds": ROUNDS,
            // In Between this is the upcoming game. Null in the lobby, before the playlist exists.
            "game": self.playlist.get(self.game_idx).map(|g| g.id()),
            "game_no": self.game_idx + 1, "games": self.playlist.len(),
            // Countdown Freeze: the clients draw the hidden clock from these two numbers.
            "limit_ms": self.game().pick_time().as_millis() as u64,
            "target_ms": if self.game() == Game::Freeze { json!(FREEZE_TARGET_MS) } else { Value::Null },
            "left_ms": left.map(|d| d.as_millis() as u64), "auto": self.auto, "slide": self.slide,
            "lang": self.lang.id(), "shuffle": self.shuffle, "wheel_on": self.wheel, "paused": self.paused.is_some(),
            "light": match (self.game(), self.phase) {
                (Game::Light, Phase::Pick { started, .. }) => json!(if self.light_green(now.saturating_duration_since(started).as_millis() as u32) { "go" } else { "stop" }),
                _ => Value::Null,
            },
            "out": self.players.values().filter(|p| p.out).count(),
            "count": self.players.len(), "max": self.max_players,
            "picked": self.players.values().filter(|p| p.pick.is_some()).count(),
            // Picks are locked once the result is drawn, so sending it during the animation leaks nothing.
            // The clients need it to land the animation on the right result.
            "result": if matches!(self.phase, Phase::Toss { .. } | Phase::Reveal { .. }) { json!(self.result) } else { Value::Null },
            // The Bible reference can give the answer away, so it is only sent with the reveal.
            "question": match (&self.question, self.phase) {
                (Some(q), Phase::Pick { .. } | Phase::Toss { .. }) => json!({"q": q.q, "a": q.a}),
                (Some(q), Phase::Reveal { .. }) => json!({"q": q.q, "a": q.a, "r": q.r}),
                _ => Value::Null,
            },
        });
        if matches!(self.phase, Phase::Spin { .. }) {
            // The games the wheel shows, sorted so the order they will be played in is not given away. `game` is where it lands.
            let mut ids: Vec<&str> = self.playlist[self.game_idx..].iter().map(|g| g.id()).collect();
            ids.sort_unstable();
            v["wheel"] = json!(ids);
        }
        v
    }

    fn flush(&mut self, now: Instant) {
        if !self.dirty {
            return;
        }
        self.dirty = false;
        let order = self.order();
        let common = self.common(now);

        let mut tv = common.clone();
        tv["top"] = order
            .iter()
            .take(10)
            .map(|id| {
                let p = &self.players[id];
                json!({"name": p.name, "emoji": p.emoji, "score": p.score, "gain": p.gain})
            })
            .collect();
        if matches!(self.phase, Phase::Toss { .. } | Phase::Reveal { .. }) {
            tv["tally"] = self.tally().into();
        }
        if matches!(self.game(), Game::TapRace | Game::Light) && matches!(self.phase, Phase::Pick { .. }) {
            let mut v: Vec<&Player> = self.players.values().filter(|p| p.taps > 0 && !p.out).collect();
            v.sort_by_key(|p| std::cmp::Reverse(p.taps));
            tv["race"] = v.iter().take(5).map(|p| json!({"name": p.name, "emoji": p.emoji, "taps": p.taps})).collect::<Vec<_>>().into();
        }
        if self.phase == Phase::Lobby {
            tv["catalog"] = Game::ALL.iter().map(|g| json!({"id": g.id(), "on": !self.disabled.contains(g)})).collect::<Vec<_>>().into();
        }
        if self.phase == Phase::Lobby {
            tv["players"] = order
                .iter()
                .map(|id| json!({"name": self.players[id].name, "emoji": self.players[id].emoji}))
                .collect();
        }
        // The host also sees every player, with an id to kick. The TV never gets ids.
        let mut host = tv.clone();
        host["roster"] = order
            .iter()
            .map(|id| {
                let p = &self.players[id];
                json!({"id": id, "name": p.name, "emoji": p.emoji, "score": p.score, "online": p.conn.is_some()})
            })
            .collect();
        let (tv, host) = (tv.to_string(), host.to_string());

        let rank: HashMap<u32, usize> = order.iter().enumerate().map(|(i, id)| (*id, i + 1)).collect();
        for c in self.conns.values() {
            match c.role {
                Role::Tv => {
                    let _ = c.tx.try_send(tv.clone());
                }
                Role::Host => {
                    let _ = c.tx.try_send(host.clone());
                }
                Role::Player(id) => {
                    let p = &self.players[&id];
                    let revealed = matches!(self.phase, Phase::Reveal { .. });
                    let mut v = common.clone();
                    v["you"] = json!({
                        "name": p.name, "emoji": p.emoji, "score": p.score, "rank": rank[&id],
                        "pick": p.pick.map(|(c, _)| c), "gain": p.gain, "taps": p.taps, "ms": p.pick.map(|(_, ms)| ms), "out": p.out,
                        "correct": if revealed { json!(p.correct) } else { Value::Null },
                        "tie": revealed && p.tie,
                    });
                    let _ = c.tx.try_send(v.to_string());
                }
                Role::Unknown => {}
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::sync::mpsc::{channel, Receiver};

    fn last(rx: &mut Receiver<String>) -> Value {
        let mut out = Value::Null;
        while let Ok(s) = rx.try_recv() {
            out = serde_json::from_str(&s).unwrap();
        }
        out
    }

    #[test]
    fn points_scale_with_speed() {
        assert_eq!(points(0, 10_000), 1000);
        assert_eq!(points(5_000, 10_000), 750);
        assert_eq!(points(10_000, 10_000), 500);
        assert_eq!(points(99_999, 10_000), 500);
    }

    #[test]
    fn names_are_cleaned() {
        assert_eq!(clean_name("  Ana\u{0}  Cruz  "), Some("Ana Cruz".into()));
        assert_eq!(clean_name("   "), None);
        assert_eq!(clean_name(&"x".repeat(40)).unwrap().chars().count(), MAX_NAME);
    }

    #[test]
    fn full_game_scores_and_rejoin() {
        let t0 = Instant::now();
        let mut r = Room::new("123456".into(), 2);
        r.draw_fn = |_| 0; // heads every time
        r.order_fn = || vec![Game::HeadTail];
        let (mut rx, mut rxs) = (Vec::new(), Vec::new());
        for c in 1..=4u64 {
            let (tx, r_) = channel(4096);
            r.connect(c, tx);
            rx.push(r_);
            rxs.push(c);
        }
        r.handle(t0, 1, ClientMsg::Host { pin: "000000".into() });
        assert_eq!(last(&mut rx[0])["t"], "badpin");
        r.handle(t0, 1, ClientMsg::Host { pin: "123456".into() });
        r.handle(t0, 2, ClientMsg::Join { token: None });
        r.handle(t0, 3, ClientMsg::Join { token: None });
        r.handle(t0, 4, ClientMsg::Join { token: None });
        assert_eq!(last(&mut rx[3])["t"], "full"); // cap is 2
        let token = last(&mut rx[1])["token"].as_str().unwrap().to_string();
        r.handle(t0, 2, ClientMsg::Rename { name: "Ana".into() });
        r.handle(t0, 3, ClientMsg::Rename { name: "ana".into() });
        assert!(r.players.values().any(|p| p.name == "ana 2"));

        r.handle(t0, 1, ClientMsg::Next);
        assert!(matches!(r.phase, Phase::Between { .. })); // rules screen first
        r.handle(t0, 1, ClientMsg::Next);
        assert!(matches!(r.phase, Phase::Pick { round: 0, .. }));
        r.handle(t0 + Duration::from_millis(2_000), 2, ClientMsg::Pick { choice: 0 }); // right, fast
        r.handle(t0 + Duration::from_millis(3_000), 2, ClientMsg::Pick { choice: 1 }); // ignored, already locked
        r.handle(t0 + Duration::from_millis(1_000), 3, ClientMsg::Pick { choice: 1 }); // wrong
        r.tick(t0 + Duration::from_millis(3_100)); // everyone picked, but the round still runs its timer
        assert!(matches!(r.phase, Phase::Pick { round: 0, .. }));
        r.tick(t0 + PICK); // timer ends: coin is drawn and in the air, nothing scored yet
        assert!(matches!(r.phase, Phase::Toss { round: 0, .. }));
        let v = last(&mut rx[1]);
        assert_eq!((v["phase"].clone(), v["result"].clone(), v["you"]["gain"].clone()), ("toss".into(), 0.into(), 0.into()));
        r.tick(t0 + PICK + TOSS); // coin lands: scores applied
        assert!(matches!(r.phase, Phase::Reveal { round: 0, .. }));
        let you = &last(&mut rx[1])["you"];
        assert_eq!(you["gain"], 900);
        assert_eq!(you["rank"], 1);
        assert_eq!(last(&mut rx[2])["you"]["gain"], 0);

        // Phone sleeps and rejoins with its token: same player, same score.
        r.disconnect(2);
        let (tx, mut rx5) = channel(4096);
        r.connect(5, tx);
        r.handle(t0, 5, ClientMsg::Join { token: Some(token) });
        r.tick(t0 + PICK + TOSS + Duration::from_secs(1));
        assert_eq!(last(&mut rx5)["you"]["score"], 900);
        assert_eq!(r.players.len(), 2);

        // Auto mode rolls into round 2, then the final.
        let t1 = t0 + PICK + TOSS + REVEAL;
        r.tick(t1);
        assert!(matches!(r.phase, Phase::Pick { round: 1, .. }));
        r.tick(t1 + PICK); // nobody picks: 0 points, round ends on the timer
        r.tick(t1 + PICK + TOSS);
        r.tick(t1 + PICK + TOSS + REVEAL);
        assert!(r.phase == Phase::Final);

        // Reset frees the slot of a player who left, keeps the one still connected.
        r.disconnect(3);
        r.handle(t0, 1, ClientMsg::Reset);
        assert!(r.phase == Phase::Lobby);
        assert_eq!(r.players.len(), 1);
        assert_eq!(r.players.values().next().unwrap().score, 0);
    }

    /// A phone rejoins with its token while the old socket is still open (Wi-Fi drop, second tab), then the new
    /// socket goes away and the host resets. The player is removed; the old socket must not be able to panic the room task.
    #[test]
    fn stale_socket_of_a_removed_player_cannot_panic_the_room() {
        let t0 = Instant::now();
        let mut r = Room::new("1".into(), 5);
        let (a_tx, mut a_rx) = channel(4096);
        r.connect(1, a_tx);
        let (b_tx, _b_rx) = channel(4096);
        r.connect(2, b_tx);
        let (h_tx, _h_rx) = channel(4096);
        r.connect(9, h_tx);
        r.handle(t0, 9, ClientMsg::Host { pin: "1".into() });
        r.handle(t0, 1, ClientMsg::Join { token: None });
        let token = last(&mut a_rx)["token"].as_str().unwrap().to_string();
        r.handle(t0, 2, ClientMsg::Join { token: Some(token) }); // takes the player over
        r.disconnect(2);
        r.handle(t0, 9, ClientMsg::Reset); // nobody is attached any more, so the player is removed
        assert!(r.players.is_empty());
        r.tick(t0); // would index the missing player
        r.handle(t0, 1, ClientMsg::Rename { name: "ghost".into() });
        r.handle(t0, 1, ClientMsg::Pick { choice: 0 });
        r.handle(t0, 1, ClientMsg::Tap);
        r.handle(t0, 1, ClientMsg::Avatar { emoji: "🎄".into() });
        r.tick(t0);
        assert!(r.players.is_empty());
    }

    /// A phone's keep-alive ping lands between a join and the next tick. It must not erase the join's pending update.
    #[test]
    fn a_ping_does_not_swallow_a_pending_update() {
        let t0 = Instant::now();
        let mut r = Room::new("1".into(), 5);
        let (tx, mut rx) = channel(4096);
        r.connect(1, tx);
        let (tx2, _rx2) = channel(4096);
        r.connect(2, tx2);
        r.handle(t0, 1, ClientMsg::Tv);
        r.tick(t0);
        let _ = last(&mut rx);
        r.handle(t0, 2, ClientMsg::Join { token: None }); // a player joins: the TV must hear about it
        r.handle(t0, 2, ClientMsg::Ping); // a ping arrives before the 200 ms tick
        r.tick(t0);
        assert_eq!(last(&mut rx)["players"].as_array().map(|a| a.len()), Some(1));
    }

    #[test]
    fn reactions_reach_only_the_tv_and_only_in_the_lobby() {
        let t0 = Instant::now();
        let mut r = Room::new("1".into(), 5);
        let (tv_tx, mut tv) = channel(4096);
        let (p_tx, mut me) = channel(4096);
        let (o_tx, mut other) = channel(4096);
        let (h_tx, _h) = channel(4096);
        for (c, tx) in [(1, tv_tx), (2, p_tx), (3, o_tx), (9, h_tx)] {
            r.connect(c, tx);
        }
        r.handle(t0, 9, ClientMsg::Host { pin: "1".into() });
        r.handle(t0, 1, ClientMsg::Tv);
        r.handle(t0, 2, ClientMsg::Join { token: None });
        r.handle(t0, 3, ClientMsg::Join { token: None });
        r.tick(t0);
        let (_, _) = (last(&mut me), last(&mut other));
        let _ = last(&mut tv);
        let react = |r: &mut Room, at: Instant, c: u64, e: &str| r.handle(at, c, ClientMsg::React { emoji: e.into() });
        react(&mut r, t0, 2, "🎉");
        let got: Value = serde_json::from_str(&tv.try_recv().unwrap()).unwrap();
        assert_eq!((got["t"].as_str(), got["emoji"].as_str()), (Some("react"), Some("🎉")));
        assert!(me.try_recv().is_err() && other.try_recv().is_err()); // other phones are not flooded
        react(&mut r, t0 + Duration::from_millis(50), 2, "🎉"); // too soon
        react(&mut r, t0 + Duration::from_millis(500), 2, "<img src=x>"); // not in the list
        react(&mut r, t0 + Duration::from_millis(500), 1, "🎉"); // the TV is not a player
        assert!(tv.try_recv().is_err());
        react(&mut r, t0 + Duration::from_millis(500), 2, "🎄"); // spaced out: fine
        assert!(tv.try_recv().is_ok());
        r.handle(t0, 9, ClientMsg::Next);
        react(&mut r, t0 + Duration::from_secs(5), 2, "🎉"); // in a game: ignored
        assert!(tv.try_recv().is_err());
    }

    #[test]
    fn a_phone_that_stops_reading_cannot_grow_the_queue() {
        let t0 = Instant::now();
        let mut r = Room::new("1".into(), 5);
        let (tx, mut rx) = channel(OUTBOX);
        r.connect(1, tx);
        r.handle(t0, 1, ClientMsg::Join { token: None });
        for i in 0..500u64 {
            r.dirty = true;
            r.tick(t0 + Duration::from_millis(i));
        }
        let mut n = 0;
        while rx.try_recv().is_ok() {
            n += 1;
        }
        assert_eq!(n, OUTBOX);
    }

    #[test]
    fn silent_sockets_are_dropped_but_identified_ones_stay() {
        let t0 = Instant::now();
        let mut r = Room::new("1".into(), 5);
        for c in 1..=2u64 {
            let (tx, _rx) = channel(4);
            r.connect(c, tx);
        }
        r.handle(t0, 2, ClientMsg::Tv);
        r.tick(t0 + HELLO_TIMEOUT + Duration::from_secs(1));
        assert!(!r.conns.contains_key(&1) && r.conns.contains_key(&2));
    }

    #[test]
    fn pin_compare() {
        assert!(same_pin("123456", "123456"));
        assert!(!same_pin("123456", "123457") && !same_pin("123456", "12345") && !same_pin("", "1"));
    }

    #[test]
    fn host_can_kick_and_end_and_players_cannot() {
        let t0 = Instant::now();
        let mut r = Room::new("1".into(), 5);
        r.order_fn = || vec![Game::HeadTail];
        let (h_tx, mut host) = channel(4096);
        let (tv_tx, mut tv) = channel(4096);
        let (a_tx, mut a) = channel(4096);
        let (b_tx, _b) = channel(4096);
        for (c, tx) in [(9, h_tx), (8, tv_tx), (1, a_tx), (2, b_tx)] {
            r.connect(c, tx);
        }
        r.handle(t0, 9, ClientMsg::Host { pin: "1".into() });
        r.handle(t0, 8, ClientMsg::Tv);
        r.handle(t0, 1, ClientMsg::Join { token: None });
        r.handle(t0, 2, ClientMsg::Join { token: None });
        let token = last(&mut a)["token"].as_str().unwrap().to_string();
        r.tick(t0);
        let roster = last(&mut host)["roster"].clone();
        assert_eq!(roster.as_array().unwrap().len(), 2);
        assert!(last(&mut tv).get("roster").is_none()); // ids stay off the big screen
        let id = |n: u64| r.players.iter().find(|(_, p)| p.conn == Some(n)).map(|(i, _)| *i).unwrap();
        let (id1, id2) = (id(1), id(2));

        r.handle(t0, 2, ClientMsg::Kick { id: id1 }); // a player cannot kick
        r.handle(t0, 2, ClientMsg::End);
        assert_eq!(r.players.len(), 2);
        r.handle(t0, 9, ClientMsg::Kick { id: id1 });
        assert!(!r.players.contains_key(&id1) && !r.conns.contains_key(&1)); // gone, and the socket is dropped
        let (tx, mut again) = channel(4096);
        r.connect(3, tx);
        r.handle(t0, 3, ClientMsg::Join { token: Some(token) }); // same phone comes back
        assert_eq!(last(&mut again)["t"], "kicked");
        assert_eq!(r.players.len(), 1);
        r.handle(t0, 9, ClientMsg::Kick { id: 9999 }); // unknown id: nothing happens
        let _ = id2;

        r.handle(t0, 9, ClientMsg::End); // lobby: nothing to end
        assert!(r.phase == Phase::Lobby);
        r.handle(t0, 9, ClientMsg::Next);
        r.handle(t0, 9, ClientMsg::Next);
        assert!(matches!(r.phase, Phase::Pick { .. }));
        r.handle(t0, 9, ClientMsg::Pause);
        r.handle(t0, 9, ClientMsg::End);
        assert!(r.phase == Phase::Final && r.paused.is_none());
        r.handle(t0, 9, ClientMsg::Reset); // a new game forgives the kicked phone
        assert!(r.banned.is_empty());
    }

    #[test]
    fn the_wheel_spins_before_each_game_and_names_the_one_it_lands_on() {
        let t0 = Instant::now();
        let mut r = Room::new("1".into(), 9);
        r.order_fn = || vec![Game::Rps, Game::Colors, Game::HeadTail];
        let (htx, _h) = channel(4096);
        r.connect(9, htx);
        r.handle(t0, 9, ClientMsg::Host { pin: "1".into() });
        r.handle(t0, 9, ClientMsg::Mode { auto: false });
        let (tx, _rx) = channel(4096);
        r.connect(1, tx);
        r.handle(t0, 1, ClientMsg::Join { token: None });
        r.handle(t0, 9, ClientMsg::Next);
        assert!(matches!(r.phase, Phase::Spin { .. }), "the first game is picked by the wheel");
        let v = r.common(t0);
        assert_eq!(v["phase"], "spin");
        assert_eq!(v["game"], "rps", "the server names the landing game");
        let mut ids: Vec<String> = v["wheel"].as_array().unwrap().iter().map(|x| x.as_str().unwrap().to_string()).collect();
        assert_eq!(ids.len(), 3);
        assert!(ids.contains(&"rps".to_string()));
        let sorted = { let mut c = ids.clone(); c.sort(); c };
        assert_eq!(ids, sorted, "sorted, so the wheel does not reveal the play order");
        ids.clear();
        // The wheel runs out on its own and hands over to the rules screen, even in manual mode (it is not a host decision).
        for m in [ClientMsg::Pick { choice: 0 }, ClientMsg::Tap, ClientMsg::React { emoji: "🎉".into() }, ClientMsg::Kick { id: 1 }] {
            r.handle(t0, 1, m); // a player cannot act during the spin (Kick is a host command)
        }
        assert!(matches!(r.phase, Phase::Spin { .. }) && r.players.len() == 1 && r.players.values().all(|p| p.pick.is_none() && p.taps == 0));
        r.tick(t0 + SPIN + Duration::from_millis(1));
        assert!(matches!(r.phase, Phase::Between { until: None }));
        assert_eq!(r.game(), Game::Rps);
        // Skipping a wheel (host Next) goes to the same rules screen.
        r.handle(t0, 9, ClientMsg::Next);
        assert!(matches!(r.phase, Phase::Pick { .. }));
        r.handle(t0, 9, ClientMsg::Skip); // next game: spins again with the two that are left
        assert!(matches!(r.phase, Phase::Spin { .. }));
        assert_eq!(r.common(t0)["wheel"].as_array().unwrap().len(), 2);
        r.handle(t0, 9, ClientMsg::Next);
        assert_eq!(r.game(), Game::Colors);
        r.handle(t0, 9, ClientMsg::Next);
        r.handle(t0, 9, ClientMsg::Skip); // the last game has nothing to choose from: no wheel
        assert!(matches!(r.phase, Phase::Between { .. }), "one game left, so no wheel");
        assert_eq!(r.game(), Game::HeadTail);
    }

    #[test]
    fn no_wheel_when_it_is_off_or_the_order_is_fixed() {
        for (wheel, shuffle) in [(false, true), (true, false)] {
            let (mut r, t0) = started(|| vec![Game::Rps, Game::Colors], 1);
            r.handle(t0, 9, ClientMsg::Reset);
            r.handle(t0, 9, ClientMsg::Wheel { on: wheel });
            r.handle(t0, 9, ClientMsg::Shuffle { on: shuffle });
            r.handle(t0, 9, ClientMsg::Next);
            assert!(matches!(r.phase, Phase::Between { .. }), "wheel={wheel} shuffle={shuffle}");
        }
    }

    #[test]
    fn the_wheel_pauses_with_the_game() {
        let t0 = Instant::now();
        let mut r = Room::new("1".into(), 9);
        r.order_fn = || vec![Game::Rps, Game::Colors];
        let (htx, _h) = channel(4096);
        r.connect(9, htx);
        r.handle(t0, 9, ClientMsg::Host { pin: "1".into() });
        let (tx, _rx) = channel(4096);
        r.connect(1, tx);
        r.handle(t0, 1, ClientMsg::Join { token: None });
        r.handle(t0, 9, ClientMsg::Next);
        r.handle(t0, 9, ClientMsg::Pause);
        r.tick(t0 + SPIN * 2);
        assert!(matches!(r.phase, Phase::Spin { .. }), "paused: the wheel does not finish");
    }

    /// Host commands that make no sense in the current phase must change nothing.
    #[test]
    fn out_of_order_host_commands_are_ignored() {
        let (mut r, t0) = started(|| vec![Game::HeadTail], 2);
        assert!(matches!(r.phase, Phase::Pick { round: 0, .. }));
        r.handle(t0, 9, ClientMsg::Lang { lang: "tl".into() }); // lobby only
        r.handle(t0, 9, ClientMsg::Shuffle { on: false });
        r.handle(t0, 9, ClientMsg::Toggle { game: "rps".into() });
        assert!(r.lang == Lang::En && r.shuffle && r.disabled.is_empty());
        r.handle(t0, 9, ClientMsg::Skip); // ends the game: final
        assert!(r.phase == Phase::Final);
        for m in [ClientMsg::Next, ClientMsg::Skip, ClientMsg::Pause, ClientMsg::End] {
            r.handle(t0, 9, m);
            assert!(r.phase == Phase::Final && r.paused.is_none());
        }
        r.handle(t0, 9, ClientMsg::Pick { choice: 0 }); // the host is not a player
        r.handle(t0, 1, ClientMsg::Pick { choice: 0 }); // too late: the round is over
        assert!(r.players.values().all(|p| p.pick.is_none() && p.score == 0)); // nothing was scored or recorded after the game ended
        r.handle(t0, 9, ClientMsg::Reset);
        r.handle(t0, 9, ClientMsg::Next); // both phones are still connected, so a new game starts
        assert!(matches!(r.phase, Phase::Between { .. }));
        r.handle(t0, 9, ClientMsg::Reset);
        r.players.clear();
        r.handle(t0, 9, ClientMsg::Next); // an empty room cannot start
        assert!(r.phase == Phase::Lobby);
    }

    #[test]
    fn rps_judging() {
        // 0 rock, 1 paper, 2 scissors
        for (pick, result, want) in [
            (1, 0, Outcome::Win), (2, 1, Outcome::Win), (0, 2, Outcome::Win),
            (0, 1, Outcome::Lose), (1, 2, Outcome::Lose), (2, 0, Outcome::Lose),
            (0, 0, Outcome::Tie), (1, 1, Outcome::Tie), (2, 2, Outcome::Tie),
        ] {
            assert_eq!(Game::Rps.judge(pick, result), want, "pick {pick} vs house {result}");
        }
        assert_eq!(Game::Colors.judge(2, 2), Outcome::Win);
        assert_eq!(Game::Colors.judge(2, 1), Outcome::Lose);
        assert_eq!(Game::HeadTail.judge(1, 1), Outcome::Win);
    }

    /// One player through a Rps game then a Colors game: ties score flat, scores carry over, then Final.
    #[test]
    fn playlist_carries_scores_across_games() {
        let t0 = Instant::now();
        let mut r = Room::new("1".into(), 5);
        r.order_fn = || vec![Game::Rps, Game::Colors];
        r.wheel = false; // the wheel has its own tests
        r.draw_fn = |g| if g == Game::Rps { 1 } else { 2 }; // house plays paper, color 2 comes up
        let (tx, mut rx) = channel(4096);
        r.connect(1, tx);
        let (htx, _hrx) = channel(4096);
        r.connect(9, htx);
        r.handle(t0, 9, ClientMsg::Host { pin: "1".into() });
        r.handle(t0, 1, ClientMsg::Join { token: None });
        r.handle(t0, 9, ClientMsg::Mode { auto: false });
        r.handle(t0, 9, ClientMsg::Next);
        assert!(matches!(r.phase, Phase::Between { until: None }));
        r.handle(t0, 9, ClientMsg::Next);
        assert!(matches!(r.phase, Phase::Pick { .. }));
        assert_eq!(r.game(), Game::Rps);

        let mut t = t0;
        let play = |r: &mut Room, t: &mut Instant, choice: u8| {
            r.handle(*t, 1, ClientMsg::Pick { choice });
            *t += PICK;
            r.tick(*t); // draw
            *t += TOSS;
            r.tick(*t); // settle
        };
        play(&mut r, &mut t, 1); // paper vs paper: tie
        let you = last(&mut rx)["you"].clone();
        assert_eq!((you["gain"].clone(), you["tie"].clone()), (250.into(), true.into()));
        r.handle(t, 9, ClientMsg::Next);
        play(&mut r, &mut t, 0); // rock vs paper: loss
        assert_eq!(r.players[&1].score, 250);
        let you = last(&mut rx)["you"].clone();
        assert_eq!((you["gain"].clone(), you["tie"].clone()), (0.into(), false.into()));
        r.handle(t, 9, ClientMsg::Next); // reveal -> next game
        assert!(matches!(r.phase, Phase::Between { until: None })); // manual mode waits for the host
        r.tick(t); // state is only sent on a tick
        assert_eq!(last(&mut rx)["game"], "colors"); // the break announces the upcoming game
        r.handle(t, 9, ClientMsg::Next);
        assert_eq!(r.game(), Game::Colors);
        play(&mut r, &mut t, 2); // color match
        assert!(r.players[&1].score > 250 + 500);
        r.handle(t, 9, ClientMsg::Next);
        play(&mut r, &mut t, 0);
        r.handle(t, 9, ClientMsg::Next);
        assert!(r.phase == Phase::Final);
    }

    /// A typo in a pack would otherwise panic mid-party, so every pack is checked here.
    #[test]
    fn packs_are_valid() {
        for g in Game::ALL {
            for lang in [Lang::En, Lang::Tl] {
                let Some(p) = g.pack(lang) else { continue };
                let name = format!("{}.{}", g.id(), lang.id());
                let qs: Vec<Question> = serde_json::from_str(p).unwrap_or_else(|e| panic!("{name}: {e}"));
                assert!(qs.len() >= 2, "{name} needs 2+ questions");
                for q in &qs {
                    assert_eq!(q.a.len(), g.choices() as usize, "{name}: {}", q.q);
                    assert!(q.c < g.choices(), "{name}: answer index out of range: {}", q.q);
                }
            }
        }
    }

    #[test]
    fn quiz_scores_correct_answer_and_majority() {
        let t0 = Instant::now();
        let mut r = Room::new("1".into(), 9);
        r.order_fn = || vec![Game::Kids, Game::Majority];
        r.wheel = false;
        let mut rx = Vec::new();
        for c in 1..=3u64 {
            let (tx, r_) = channel(4096);
            r.connect(c, tx);
            rx.push(r_);
            r.handle(t0, c, ClientMsg::Join { token: None });
        }
        let (htx, _h) = channel(4096);
        r.connect(9, htx);
        r.handle(t0, 9, ClientMsg::Host { pin: "1".into() });
        r.handle(t0, 9, ClientMsg::Mode { auto: false });
        r.handle(t0, 9, ClientMsg::Next);
        r.handle(t0, 9, ClientMsg::Next);
        let c = r.question.as_ref().unwrap().c;
        r.handle(t0, 1, ClientMsg::Pick { choice: c });
        r.handle(t0, 2, ClientMsg::Pick { choice: (c + 1) % 4 });
        r.tick(t0 + QUIZ_PICK); // quizzes settle at once, with no animation phase
        assert!(matches!(r.phase, Phase::Reveal { .. }));
        assert_eq!(r.players[&1].gain, 1000); // right answer at 0 ms
        assert!(r.players[&2].gain == 0 && r.players[&3].gain == 0); // wrong answer, and no answer
        // Majority: two pick option 1, one picks 0, so 1 is the result and the two score.
        r.handle(t0, 9, ClientMsg::Next); // round 2
        r.handle(t0, 9, ClientMsg::Skip); // game over -> Between
        r.handle(t0, 9, ClientMsg::Next); // start Majority
        assert_eq!(r.game(), Game::Majority);
        let t = t0 + Duration::from_secs(1);
        r.handle(t, 1, ClientMsg::Pick { choice: 1 });
        r.handle(t, 2, ClientMsg::Pick { choice: 1 });
        r.handle(t, 3, ClientMsg::Pick { choice: 0 });
        r.tick(t + PICK);
        assert_eq!(r.result, Some(1));
        assert!(r.players[&1].gain > 0 && r.players[&2].gain > 0 && r.players[&3].gain == 0);
    }

    #[test]
    fn freeze_points_fall_with_distance() {
        assert_eq!(freeze_points(FREEZE_TARGET_MS), 1000);
        assert_eq!(freeze_points(FREEZE_TARGET_MS + 1500), 500);
        assert_eq!(freeze_points(FREEZE_TARGET_MS - 1500), 500); // early and late count the same
        assert_eq!(freeze_points(0), 0);
        assert_eq!(freeze_points(FREEZE_TARGET_MS + 9000), 0);
    }

    fn started(order: fn() -> Vec<Game>, n: u64) -> (Room, Instant) {
        let t0 = Instant::now();
        let mut r = Room::new("1".into(), 9);
        r.order_fn = order;
        let (htx, _h) = channel(4096);
        r.connect(9, htx);
        r.handle(t0, 9, ClientMsg::Host { pin: "1".into() });
        r.handle(t0, 9, ClientMsg::Mode { auto: false });
        for c in 1..=n {
            let (tx, rx) = channel(4096);
            std::mem::forget(rx); // keep the channel open for the whole test
            r.connect(c, tx);
            r.handle(t0, c, ClientMsg::Join { token: None });
        }
        r.handle(t0, 9, ClientMsg::Next); // rules
        r.handle(t0, 9, ClientMsg::Next); // first round
        (r, t0)
    }

    #[test]
    fn tap_race_scores_by_share_and_ignores_floods() {
        let (mut r, t0) = started(|| vec![Game::TapRace], 3);
        assert_eq!(r.game(), Game::TapRace);
        for i in 0..40u64 {
            r.handle(t0 + Duration::from_millis(100 * i), 1, ClientMsg::Tap); // 10 taps a second: all count
        }
        for _ in 0..200 {
            r.handle(t0 + Duration::from_millis(500), 2, ClientMsg::Tap); // a flood in one instant: only the first counts
        }
        for i in 0..20u64 {
            r.handle(t0 + Duration::from_millis(200 * i), 3, ClientMsg::Tap);
        }
        r.handle(t0, 1, ClientMsg::Pick { choice: 0 }); // Pick does nothing in a tap game
        r.tick(t0 + PICK);
        assert!(matches!(r.phase, Phase::Reveal { .. })); // no animation phase
        assert_eq!((r.players[&1].taps, r.players[&2].taps, r.players[&3].taps), (40, 1, 20));
        assert_eq!((r.players[&1].gain, r.players[&2].gain, r.players[&3].gain), (1000, 25, 500));
    }

    #[test]
    fn freeze_scores_the_first_tap_only() {
        let (mut r, t0) = started(|| vec![Game::Freeze], 3);
        r.handle(t0 + Duration::from_millis(FREEZE_TARGET_MS as u64), 1, ClientMsg::Tap); // dead on
        r.handle(t0 + Duration::from_millis(FREEZE_TARGET_MS as u64 - 1500), 2, ClientMsg::Tap);
        r.handle(t0 + Duration::from_millis(FREEZE_TARGET_MS as u64), 2, ClientMsg::Tap); // second tap ignored
        r.tick(t0 + FREEZE_PICK); // player 3 never tapped
        assert_eq!((r.players[&1].gain, r.players[&2].gain, r.players[&3].gain), (1000, 500, 0));
    }

    #[test]
    fn host_can_switch_games_off_but_not_all() {
        let t0 = Instant::now();
        let mut r = Room::new("1".into(), 9);
        r.order_fn = || Game::ALL.to_vec();
        let (htx, _h) = channel(4096);
        r.connect(9, htx);
        r.handle(t0, 9, ClientMsg::Host { pin: "1".into() });
        for g in Game::ALL {
            r.handle(t0, 9, ClientMsg::Toggle { game: g.id().into() });
        }
        assert_eq!(r.disabled.len(), Game::ALL.len() - 1); // the last game stays on
        r.handle(t0, 9, ClientMsg::Toggle { game: "bogus".into() }); // unknown ids are ignored
        let on = Game::ALL.into_iter().find(|g| !r.disabled.contains(g)).unwrap();
        let (tx, _rx) = channel(4096);
        r.connect(1, tx);
        r.handle(t0, 1, ClientMsg::Join { token: None });
        r.handle(t0, 9, ClientMsg::Next);
        assert_eq!(r.playlist, vec![on]);
        r.handle(t0, 9, ClientMsg::Toggle { game: on.id().into() }); // locked once the game has started
        assert_eq!(r.disabled.len(), Game::ALL.len() - 1);
    }

    #[test]
    fn majority_breaks_ties_among_the_tied_only() {
        for _ in 0..50 {
            assert!(majority(&[3, 1, 3]) != 1);
        }
        assert_eq!(majority(&[0, 2]), 1);
    }

    #[test]
    fn pin_lock_survives_new_sockets() {
        let t0 = Instant::now();
        let mut r = Room::new("123456".into(), 5);
        for c in 1..=6u64 {
            let (tx, _rx) = channel(4096);
            r.connect(c, tx);
            r.handle(t0, c, ClientMsg::Host { pin: "000000".into() }); // each guess comes from a fresh socket
        }
        let (tx, mut rx) = channel(4096);
        r.connect(7, tx);
        r.handle(t0, 7, ClientMsg::Host { pin: "123456".into() }); // right PIN, still locked out
        assert_eq!(last(&mut rx)["t"], "locked");
        assert!(r.conns[&7].role == Role::Unknown);
        r.handle(t0 + PIN_LOCK, 7, ClientMsg::Host { pin: "123456".into() });
        assert!(r.conns[&7].role == Role::Host);
    }

    #[test]
    fn pin_lock_is_per_client_address() {
        let t0 = Instant::now();
        let mut r = Room::new("123456".into(), 5);
        let (guest, host): (IpAddr, IpAddr) = ("192.168.1.20".parse().unwrap(), "192.168.1.5".parse().unwrap());
        for c in 1..=6u64 {
            let (tx, _rx) = channel(4096);
            r.connect_from(c, tx, guest);
            r.handle(t0, c, ClientMsg::Host { pin: "000000".into() });
        }
        let (tx, mut rx) = channel(4096);
        r.connect_from(7, tx, host);
        r.handle(t0, 7, ClientMsg::Host { pin: "123456".into() }); // the guest's failures do not lock the host
        assert!(r.conns[&7].role == Role::Host);
        let (tx, mut rx2) = channel(4096);
        r.connect_from(8, tx, guest);
        r.handle(t0, 8, ClientMsg::Host { pin: "123456".into() }); // the guest stays locked, even with the right PIN
        assert_eq!(last(&mut rx2)["t"], "locked");
        let _ = last(&mut rx);
    }

    #[test]
    fn red_light_puts_out_red_tappers_but_forgives_the_grace_window() {
        let (mut r, t0) = started(|| vec![Game::Light], 4);
        r.schedule = vec![2000, 4000, 6000]; // green to 2 s, red 2-4 s (taps before 2.5 s are forgiven), green 4-6 s
        let at = |ms: u64| t0 + Duration::from_millis(ms);
        r.handle(at(500), 1, ClientMsg::Tap);
        r.handle(at(1000), 1, ClientMsg::Tap);
        r.handle(at(500), 2, ClientMsg::Tap);
        r.handle(at(3000), 2, ClientMsg::Tap); // red: out
        r.handle(at(4500), 2, ClientMsg::Tap); // already out, ignored
        r.handle(at(2200), 3, ClientMsg::Tap); // just turned red: ignored, not punished
        r.handle(at(4500), 3, ClientMsg::Tap);
        r.tick(t0 + LIGHT_PICK);
        assert!(r.players[&2].out && !r.players[&3].out);
        assert_eq!((r.players[&1].gain, r.players[&2].gain, r.players[&3].gain, r.players[&4].gain), (1000, 0, 500, 0));
    }

    #[test]
    fn roulette_scores_by_color_and_pays_green_flat() {
        let (mut r, t0) = started(|| vec![Game::Roulette], 3);
        r.draw_fn = |_| 0; // slot 0 is green
        assert_eq!(ROULETTE_COLOR[0], 2);
        r.handle(t0 + Duration::from_millis(5_000), 1, ClientMsg::Pick { choice: 2 }); // green
        r.handle(t0 + Duration::from_millis(1_000), 2, ClientMsg::Pick { choice: 0 }); // red
        r.tick(t0 + PICK);
        r.tick(t0 + PICK + TOSS);
        assert_eq!((r.players[&1].gain, r.players[&2].gain, r.players[&3].gain), (1000, 0, 0));
        assert_eq!(Game::Roulette.judge(0, 1), Outcome::Win); // red on slot 1
        assert_eq!(Game::Roulette.judge(1, 1), Outcome::Lose);
        let counts = (0..3).map(|c| ROULETTE_COLOR.iter().filter(|&&x| x == c).count()).collect::<Vec<_>>();
        assert_eq!(counts, vec![5, 5, 2]);
    }

    #[test]
    fn host_sets_language_and_order_in_the_lobby() {
        let t0 = Instant::now();
        let mut r = Room::new("1".into(), 9);
        r.order_fn = || vec![Game::Bible, Game::Rps];
        let (htx, _h) = channel(4096);
        r.connect(9, htx);
        r.handle(t0, 9, ClientMsg::Host { pin: "1".into() });
        r.handle(t0, 9, ClientMsg::Lang { lang: "tl".into() });
        r.handle(t0, 9, ClientMsg::Shuffle { on: false });
        let (tx, _rx) = channel(4096);
        r.connect(1, tx);
        r.handle(t0, 1, ClientMsg::Join { token: None });
        r.handle(t0, 9, ClientMsg::Next);
        assert_eq!(r.playlist, Game::ALL.to_vec()); // fixed order, not the shuffled one
        r.playlist = vec![Game::Bible];
        r.handle(t0, 9, ClientMsg::Mode { auto: false });
        r.handle(t0, 9, ClientMsg::Next);
        let q = r.question.clone().unwrap();
        assert!(Game::Bible.pack(Lang::Tl).unwrap().contains(&q.q));
        r.handle(t0, 9, ClientMsg::Lang { lang: "en".into() }); // locked once the games have started
        assert_eq!(r.lang, Lang::Tl);
    }

    #[test]
    fn players_choose_only_listed_avatars() {
        let (mut r, t0) = started(|| vec![Game::Rps], 2);
        let before = r.players[&1].emoji;
        r.handle(t0, 1, ClientMsg::Avatar { emoji: "not an avatar".into() });
        assert_eq!(r.players[&1].emoji, before);
        let pick = names::avatars()[3];
        r.handle(t0, 1, ClientMsg::Avatar { emoji: pick.into() });
        assert_eq!(r.players[&1].emoji, pick);
    }

    #[test]
    fn pause_freezes_the_clock_and_resume_gives_the_time_back() {
        let (mut r, t0) = started(|| vec![Game::Freeze], 2);
        let at = |ms: u64| t0 + Duration::from_millis(ms);
        r.handle(at(3000), 9, ClientMsg::Pause);
        r.handle(at(4000), 1, ClientMsg::Tap); // ignored while paused
        r.tick(at(60_000)); // the round does not end while paused
        assert!(matches!(r.phase, Phase::Pick { .. }));
        assert!(r.players[&1].pick.is_none());
        r.handle(at(63_000), 9, ClientMsg::Pause); // 60 s paused: 3 s of the 8 s are gone, so the round now ends at 68 s
        r.handle(at(66_000), 1, ClientMsg::Tap); // 6.0 s of play time: dead on
        r.tick(at(67_900));
        assert!(matches!(r.phase, Phase::Pick { .. }));
        r.tick(at(68_100));
        assert!(matches!(r.phase, Phase::Reveal { .. }));
        assert_eq!(r.players[&1].gain, 1000);
    }
}
