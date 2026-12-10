use serde::Deserialize;
use tokio::sync::mpsc::Sender;

/// Messages a browser may send. Anything that fails to parse is dropped.
#[derive(Deserialize, Debug)]
#[serde(tag = "t", rename_all = "lowercase")]
pub enum ClientMsg {
    Tv,
    Host { pin: String },
    Join { token: Option<String> },
    Rename { name: String },
    Pick { choice: u8 },
    Tap,
    /// Host, lobby only.
    Lang { lang: String },
    Shuffle { on: bool },
    /// Host, lobby only: spin a wheel before each game to pick it.
    Wheel { on: bool },
    Avatar { emoji: String },
    /// Player, lobby only: an emoji that floats up the TV while everyone waits.
    React { emoji: String },
    /// Host, lobby only: switch a game on or off for this session.
    Toggle { game: String },
    Next,
    /// Host: remove a player and refuse their token for the rest of this session.
    Kick { id: u32 },
    /// Host: stop the game now and show the final podium.
    End,
    /// Host: freeze or resume the clock.
    Pause,
    Skip,
    Slide { n: u8 },
    Mode { auto: bool },
    Reset,
    Ping,
}

pub enum Cmd {
    Connect { conn: u64, tx: Sender<String>, ip: std::net::IpAddr },
    Msg { conn: u64, msg: ClientMsg },
    Disconnect { conn: u64 },
}
