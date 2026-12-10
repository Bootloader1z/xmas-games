use rand::random_range;

const ADJ: [&str; 24] = [
    "Jolly", "Merry", "Cozy", "Snowy", "Sparkly", "Frosty", "Giggly", "Bouncy", "Cheery", "Bright",
    "Happy", "Lucky", "Sunny", "Peppy", "Zesty", "Fluffy", "Mighty", "Swift", "Gentle", "Brave",
    "Dandy", "Glowing", "Festive", "Toasty",
];

// Noun and its matching emoji avatar.
const NOUNS: [(&str, &str); 20] = [
    ("Reindeer", "🦌"), ("Snowman", "⛄"), ("Star", "⭐"), ("Bell", "🔔"), ("Gift", "🎁"),
    ("Cookie", "🍪"), ("Tree", "🎄"), ("Elf", "🧝"), ("Penguin", "🐧"), ("Parol", "🏮"),
    ("Santa", "🎅"), ("Stocking", "🧦"), ("Sleigh", "🛷"), ("Snowflake", "❄️"), ("Candle", "🕯️"),
    ("Carol", "🎶"), ("Angel", "👼"), ("Bear", "🐻"), ("Fox", "🦊"), ("Owl", "🦉"),
];

pub fn random() -> (String, &'static str) {
    let (noun, emoji) = NOUNS[random_range(0..NOUNS.len())];
    (format!("{} {}", ADJ[random_range(0..ADJ.len())], noun), emoji)
}

/// Every avatar a player can pick. The server only accepts one of these.
pub fn avatars() -> Vec<&'static str> {
    NOUNS.iter().map(|(_, e)| *e).collect()
}

/// What a waiting player may throw onto the TV. The server only accepts one of these.
pub const REACTIONS: [&str; 8] = ["🎄", "🎅", "⭐", "🎁", "🔔", "❤️", "👏", "🎉"];

pub fn reaction(s: &str) -> Option<&'static str> {
    REACTIONS.iter().copied().find(|e| *e == s)
}

pub fn avatar(s: &str) -> Option<&'static str> {
    NOUNS.iter().map(|(_, e)| *e).find(|e| *e == s)
}
