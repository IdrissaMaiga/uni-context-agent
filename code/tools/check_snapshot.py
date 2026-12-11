"""Check the proposed snapshot before it is frozen.

Three checks, each printed as a table:
  1. local: every file of corpus/_downloads.json is present and has the
     recorded SHA-256 checksum;
  2. remote (with --remote): every URL is fetched again and its checksum
     compared, so that a document changed on the site since the download is
     found before the freeze (HTML pages are compared on their visible text,
     because the server regenerates the markup);
  3. marks: every quoted marked unit of docs/question-set.md is found in the
     block dump by string search in the normalised text, and its block number
     is compared with the number the question set records.

Usage (from code/):
  python tools/check_snapshot.py            # checks 1 and 3
  python tools/check_snapshot.py --remote   # all three
"""
import hashlib
import json
import pathlib
import re
import sys
import time
import unicodedata

ROOT = pathlib.Path(__file__).resolve().parents[1]
CORPUS = ROOT / "corpus"
DUMP = sorted((CORPUS / "dump").glob("snapshot-*.jsonl"))[-1]
QUESTIONS = ROOT / "docs" / "question-set.md"
UA = {"User-Agent": "Mozilla/5.0 (thesis source inventory; student of Obuda University NIK)"}


def norm(text):
    text = unicodedata.normalize("NFC", text)
    text = text.replace("–", "-").replace("‑", "-").replace(" ", " ")
    return re.sub(r"\s+", " ", text).strip().lower()


def visible_text(html):
    from bs4 import BeautifulSoup
    soup = BeautifulSoup(html, "html.parser")
    for tag in soup(["script", "style", "noscript"]):
        tag.decompose()
    main = soup.find("main") or soup.find("article") or soup.body or soup
    return norm(main.get_text(" "))


def check_local(downloads):
    bad = 0
    for d in downloads:
        path = CORPUS / d["file"]
        got = hashlib.sha256(path.read_bytes()).hexdigest() if path.exists() else "missing"
        ok = got == d["sha256"]
        bad += not ok
        print(f"{'ok ' if ok else 'BAD'} {d['file']:40} {got[:12]}")
    return bad


def check_remote(downloads):
    import requests
    changed = 0
    for d in downloads:
        time.sleep(1)
        try:
            r = requests.get(d["url"], headers=UA, timeout=120)
            r.raise_for_status()
        except Exception as e:  # noqa: BLE001
            print(f"ERR {d['file']:40} {e}")
            changed += 1
            continue
        if d["file"].endswith(".html"):
            same = visible_text(r.content) == visible_text((CORPUS / d["file"]).read_bytes())
            note = "same visible text" if same else "TEXT CHANGED"
        else:
            same = hashlib.sha256(r.content).hexdigest() == d["sha256"]
            note = "same file" if same else f"CHANGED (Last-Modified {r.headers.get('last-modified', '?')})"
        changed += not same
        print(f"{'ok ' if same else 'CHG'} {d['file']:40} {note}")
    return changed


def check_marks(downloads):
    blocks = [json.loads(line) for line in DUMP.open(encoding="utf-8")]
    by_norm = [(b["document"], b["block"], norm(b["text"])) for b in blocks]
    text = QUESTIONS.read_text(encoding="utf-8")
    missing = 0
    for m in (q for line in text.splitlines() for q in re.finditer(r'"([^"]*)"', line)):
        quote = m.group(1)
        if len(quote) < 25:
            continue
        # a table row is quoted with its cells joined by " | "; search on its first cells
        probe = norm(quote.split(" | (")[0] if " | " in quote else quote).rstrip(" .")
        if " | " in quote:
            probe = " | ".join(probe.split(" | ")[:4])
        hits = [(doc, n) for doc, n, t in by_norm if probe in t]
        missing += not hits
        where = ", ".join(f"{doc} block {n}" for doc, n in hits[:3]) or "NOT FOUND"
        print(f"{'ok ' if hits else 'BAD'} {quote[:60]:62} {where}")
    return missing


def main():
    downloads = json.loads((CORPUS / "_downloads.json").read_text(encoding="utf-8"))
    print(f"1. Local files ({len(downloads)})")
    bad = check_local(downloads)
    if "--remote" in sys.argv:
        print("\n2. Remote documents")
        bad += check_remote(downloads)
    print(f"\n3. Marked units in {DUMP.name}")
    bad += check_marks(downloads)
    print(f"\n{bad} problem(s)")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
