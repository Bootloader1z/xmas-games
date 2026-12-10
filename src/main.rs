mod names;
mod proto;
mod room;

use axum::{
    extract::{
        ws::{Message, WebSocket, WebSocketUpgrade},
        ConnectInfo, State,
    },
    http::{header, HeaderMap, StatusCode, Uri},
    response::{IntoResponse, Response},
    routing::get,
    Json, Router,
};
use futures_util::{SinkExt, StreamExt};
use proto::{ClientMsg, Cmd};
use rust_embed::RustEmbed;
use serde_json::json;
use std::{
    collections::HashMap,
    net::{SocketAddr, UdpSocket},
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc, OnceLock,
    },
    time::{Duration, Instant},
};
use tokio::sync::mpsc::{channel, unbounded_channel, UnboundedSender};

#[derive(RustEmbed)]
#[folder = "web/dist"]
struct Assets;

// Fastest honest client: Tap Race allows 20 taps a second, plus a keep-alive ping.
const MAX_MSGS_PER_SEC: u32 = 60;

struct App {
    cmd: UnboundedSender<Cmd>,
    next_conn: AtomicU64,
    title: String,
    ssid: String,
    pass: String,
    /// Fixed by XMAS_HOST. None means: look the LAN IP up on every request, so a changed network needs no restart.
    host: Option<String>,
    port: u16,
}

/// KEY=VALUE lines of a .env file. Blank lines and # comments are skipped; quotes around a value are removed.
fn parse_dotenv(s: &str) -> HashMap<String, String> {
    s.lines()
        .filter_map(|l| l.trim().split_once('='))
        .filter(|(k, _)| !k.trim_start().starts_with('#'))
        .map(|(k, v)| (k.trim().to_string(), v.trim().trim_matches(['"', '\'']).to_string()))
        .collect()
}

/// A real environment variable wins over the `.env` file in the directory the server starts in.
fn var(k: &str) -> Option<String> {
    static DOTENV: OnceLock<HashMap<String, String>> = OnceLock::new();
    let file = DOTENV.get_or_init(|| std::fs::read_to_string(".env").map(|s| parse_dotenv(&s)).unwrap_or_default());
    std::env::var(k).ok().or_else(|| file.get(k).cloned())
}

fn env(k: &str, d: &str) -> String {
    var(k).unwrap_or_else(|| d.to_string())
}

/// LAN address of the interface that routes to the network. UDP connect sends no packets.
fn lan_ip() -> String {
    UdpSocket::bind("0.0.0.0:0")
        .and_then(|s| s.connect("192.168.255.255:9").map(|_| s))
        .and_then(|s| s.local_addr())
        .map(|a| a.ip().to_string())
        .unwrap_or_else(|_| "127.0.0.1".into())
}

fn qr_svg(data: &str) -> Response {
    match qrcode::QrCode::new(data.as_bytes()) {
        Ok(c) => {
            let svg = c.render::<qrcode::render::svg::Color>().min_dimensions(300, 300).quiet_zone(true).build();
            ([(header::CONTENT_TYPE, "image/svg+xml"), (header::CACHE_CONTROL, "no-store")], svg).into_response()
        }
        Err(_) => StatusCode::INTERNAL_SERVER_ERROR.into_response(),
    }
}

/// Escape the characters WIFI: QR payloads treat as special.
fn wifi_esc(s: &str) -> String {
    s.chars().flat_map(|c| if "\\;,:\"".contains(c) { vec!['\\', c] } else { vec![c] }).collect()
}

impl App {
    fn host(&self) -> String {
        self.host.clone().unwrap_or_else(lan_ip)
    }
    fn join_url(&self) -> String {
        let port = if self.port == 80 { String::new() } else { format!(":{}", self.port) };
        format!("http://{}{}", self.host(), port)
    }
    fn wifi_payload(&self) -> String {
        if self.pass.is_empty() {
            format!("WIFI:T:nopass;S:{};;", wifi_esc(&self.ssid))
        } else {
            format!("WIFI:T:WPA;S:{};P:{};;", wifi_esc(&self.ssid), wifi_esc(&self.pass))
        }
    }
}

async fn info(State(a): State<Arc<App>>) -> impl IntoResponse {
    ([(header::CACHE_CONTROL, "no-store")], Json(json!({"title": a.title, "ssid": a.ssid, "pass": a.pass, "url": a.join_url()})))
}

async fn qr_wifi(State(a): State<Arc<App>>) -> Response {
    qr_svg(&a.wifi_payload())
}

async fn qr_join(State(a): State<Arc<App>>) -> Response {
    qr_svg(&a.join_url())
}

/// A browser always sends Origin on a WebSocket upgrade. A page from another site (open on a phone or laptop on the LAN) must not drive this room.
fn same_origin(h: &HeaderMap) -> bool {
    let Some(origin) = h.get(header::ORIGIN) else { return true }; // non-browser clients (bots, tests) send none
    let host = h.get(header::HOST).and_then(|v| v.to_str().ok()).unwrap_or_default();
    origin.to_str().ok().and_then(|o| o.split_once("://")).is_some_and(|(_, o)| o == host)
}

async fn ws_route(State(a): State<Arc<App>>, ConnectInfo(peer): ConnectInfo<SocketAddr>, headers: HeaderMap, ws: WebSocketUpgrade) -> Response {
    if !same_origin(&headers) {
        return StatusCode::FORBIDDEN.into_response();
    }
    ws.max_message_size(1024).on_upgrade(move |s| socket(a, s, peer.ip()))
}

/// Same-origin only; inline styles are needed by Vue's :style bindings.
async fn security_headers(mut res: Response) -> Response {
    let h = res.headers_mut();
    for (k, v) in [
        ("content-security-policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' ws: wss:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"),
        ("x-content-type-options", "nosniff"),
        ("x-frame-options", "DENY"),
        ("referrer-policy", "no-referrer"),
    ] {
        h.insert(header::HeaderName::from_static(k), header::HeaderValue::from_static(v));
    }
    res
}

async fn socket(app: Arc<App>, ws: WebSocket, ip: std::net::IpAddr) {
    let conn = app.next_conn.fetch_add(1, Ordering::Relaxed);
    let (mut sink, mut stream) = ws.split();
    let (tx, mut rx) = channel::<String>(room::OUTBOX);
    let _ = app.cmd.send(Cmd::Connect { conn, tx, ip });
    let mut writer = tokio::spawn(async move {
        while let Some(s) = rx.recv().await {
            if sink.send(Message::Text(s.into())).await.is_err() {
                break;
            }
        }
    });
    let mut window = (Instant::now(), 0u32);
    // Ends when the browser closes, or when the room drops our sender (too many bad PINs).
    loop {
        tokio::select! {
            m = stream.next() => match m {
                Some(Ok(Message::Text(t))) => {
                    if window.0.elapsed() >= Duration::from_secs(1) {
                        window = (Instant::now(), 0);
                    }
                    window.1 += 1;
                    if window.1 > MAX_MSGS_PER_SEC {
                        continue; // dropped, not disconnected: a kid mashing the button must keep their seat
                    }
                    if let Ok(msg) = serde_json::from_str::<ClientMsg>(&t) {
                        let _ = app.cmd.send(Cmd::Msg { conn, msg });
                    }
                }
                Some(Ok(_)) => {}
                _ => break,
            },
            _ = &mut writer => break,
        }
    }
    writer.abort();
    let _ = app.cmd.send(Cmd::Disconnect { conn });
}

async fn assets(uri: Uri) -> Response {
    let path = uri.path().trim_start_matches('/');
    let file = Assets::get(path).map(|f| (path, f)).or_else(|| {
        // Pages are one Vue app; unknown paths (/tv, /host) get index.html.
        (!path.contains('.')).then(|| Assets::get("index.html").map(|f| ("index.html", f))).flatten()
    });
    match file {
        Some((p, f)) => {
            let mime = mime_guess::from_path(p).first_or_octet_stream();
            let cache = if p == "index.html" { "no-cache" } else { "public, max-age=3600" };
            ([(header::CONTENT_TYPE, mime.to_string()), (header::CACHE_CONTROL, cache.to_string())], f.data).into_response()
        }
        None => StatusCode::NOT_FOUND.into_response(),
    }
}

#[tokio::main]
async fn main() {
    let port: u16 = env("XMAS_PORT", "8080").parse().expect("XMAS_PORT must be a number");
    let max: usize = env("XMAS_MAX_PLAYERS", "90").parse().expect("XMAS_MAX_PLAYERS must be a number");
    let pin = var("XMAS_PIN").unwrap_or_else(|| format!("{:06}", rand::random_range(0..1_000_000)));
    let host = var("XMAS_HOST").filter(|h| !h.trim().is_empty());
    // Shown on the TV and the browser tab. A long title would not fit the TV header.
    let title: String = env("XMAS_TITLE", "Party Games").trim().chars().take(40).collect();
    let title = if title.is_empty() { "Party Games".to_string() } else { title };

    let (cmd, mut rx) = unbounded_channel::<Cmd>();
    let app = Arc::new(App {
        cmd,
        next_conn: AtomicU64::new(1),
        title,
        ssid: env("XMAS_SSID", "XmasParty"),
        pass: env("XMAS_WIFI_PASS", ""),
        host,
        port,
    });

    println!(
        "{t}\n  Players join : {u}\n  TV           : {u}/tv\n  Host         : {u}/host   PIN {pin}\n  Max players  : {max}",
        t = app.title,
        u = app.join_url()
    );

    tokio::spawn(async move {
        let mut room = room::Room::new(pin, max);
        let mut tick = tokio::time::interval(Duration::from_millis(200));
        loop {
            tokio::select! {
                _ = tick.tick() => room.tick(Instant::now()),
                Some(c) = rx.recv() => match c {
                    Cmd::Connect { conn, tx, ip } => room.connect_from(conn, tx, ip),
                    Cmd::Msg { conn, msg } => room.handle(Instant::now(), conn, msg),
                    Cmd::Disconnect { conn } => room.disconnect(conn),
                },
            }
        }
    });

    let router = Router::new()
        .route("/ws", get(ws_route))
        .route("/api/info", get(info))
        .route("/api/qr/wifi.svg", get(qr_wifi))
        .route("/api/qr/join.svg", get(qr_join))
        .fallback(assets)
        .layer(axum::middleware::map_response(security_headers))
        .with_state(app);

    let listener = tokio::net::TcpListener::bind(("0.0.0.0", port)).await.expect("cannot bind port (is it in use?)");
    axum::serve(listener, router.into_make_service_with_connect_info::<SocketAddr>()).await.unwrap();
}

#[cfg(test)]
mod tests {
    use super::{parse_dotenv, same_origin};
    use axum::http::{header, HeaderMap, HeaderValue};

    #[test]
    fn websocket_origin_must_match_host() {
        let h = |origin: Option<&str>, host: &str| {
            let mut m = HeaderMap::new();
            m.insert(header::HOST, HeaderValue::from_str(host).unwrap());
            if let Some(o) = origin {
                m.insert(header::ORIGIN, HeaderValue::from_str(o).unwrap());
            }
            m
        };
        assert!(same_origin(&h(None, "192.168.1.5:8080")));
        assert!(same_origin(&h(Some("http://192.168.1.5:8080"), "192.168.1.5:8080")));
        assert!(!same_origin(&h(Some("http://evil.example"), "192.168.1.5:8080")));
        assert!(!same_origin(&h(Some("http://192.168.1.5:9999"), "192.168.1.5:8080")));
        assert!(!same_origin(&h(Some("null"), "192.168.1.5:8080")));
    }

    #[test]
    fn dotenv_lines() {
        let m = parse_dotenv("# comment\nXMAS_TITLE = \"Year-End Party\"\n\nXMAS_PIN=123456\nbad line\n  # XMAS_PORT=1\nXMAS_SSID='My Wi-Fi'\n");
        assert_eq!(m["XMAS_TITLE"], "Year-End Party");
        assert_eq!(m["XMAS_PIN"], "123456");
        assert_eq!(m["XMAS_SSID"], "My Wi-Fi");
        assert!(!m.contains_key("XMAS_PORT") && m.len() == 3);
    }
}
