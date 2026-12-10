#!/usr/bin/env python3
"""Builds packs/verses.en.json (NKJV) and packs/verses.tl.json (Magandang Balita) for the "Name the verse" game.

Verse text is read from the OSIS XML files, never typed by hand. Usage:
    python3 tools/make_verses_pack.py "/Users/matthewl/Desktop/Projects/BIBLE XML"
The answer slot rotates through A-D so the right answer is not always in the same place.
"""
import json, random, re, sys
import xml.etree.ElementTree as ET
from pathlib import Path

# (OSIS book, chapter, verse). Short, well-known verses only: they must fit on a phone and a TV.
REFS = [
    ("John", 3, 16), ("Ps", 23, 1), ("Phil", 4, 13), ("Prov", 3, 5), ("Rom", 8, 28), ("Jer", 29, 11),
    ("Isa", 41, 10), ("Josh", 1, 9), ("Matt", 6, 33), ("Gen", 1, 1), ("John", 1, 1), ("Rom", 3, 23),
    ("Eph", 2, 8), ("Matt", 5, 16), ("Ps", 119, 105), ("1John", 4, 8), ("Luke", 2, 11), ("Matt", 28, 20),
    ("Heb", 11, 1), ("Gal", 5, 22), ("Ps", 46, 1), ("Prov", 22, 6), ("John", 14, 6), ("Rom", 6, 23),
]
MAX_CHARS = 190
OUT = Path(__file__).resolve().parent.parent / "packs"


def load(path):
    root = ET.parse(path).getroot()
    ns = {"o": root.tag.split("}")[0].strip("{")}
    books, verses = {}, {}
    for div in root.iterfind(".//o:div[@type='book']", ns):
        books[div.get("osisID")] = div.get("name")
    for v in root.iterfind(".//o:verse", ns):
        verses[v.get("osisID")] = re.sub(r"\s+", " ", "".join(v.itertext())).strip()
    return books, verses


def build(path, lang, rng):
    books, verses = load(path)
    rows = []
    for b, c, v in REFS:
        text = verses.get(f"{b}.{c}.{v}")
        if not text or b not in books:
            print(f"  {lang}: missing {b} {c}:{v}, skipped")
            continue
        if len(text) > MAX_CHARS:
            print(f"  {lang}: {b} {c}:{v} is {len(text)} chars, skipped")
            continue
        rows.append((f"{books[b]} {c}:{v}", text))
    refs = [r for r, _ in rows]
    out = []
    for i, (ref, text) in enumerate(rows):
        wrong = rng.sample([r for r in refs if r != ref], 3)
        slot = i % 4
        a = wrong[:slot] + [ref] + wrong[slot:]
        out.append({"q": "\u201c" + text + "\u201d", "a": a, "c": slot})
    (OUT / f"verses.{lang}.json").write_text("[\n" + ",\n".join("  " + json.dumps(o, ensure_ascii=False) for o in out) + "\n]\n")
    print(f"{lang}: {len(out)} questions")


if __name__ == "__main__":
    src = Path(sys.argv[1])
    rng = random.Random(2026)
    build(src / "NKJV.xml", "en", rng)
    build(src / "mbbtag.xml", "tl", rng)
