"""Collect the subject description pages of the full-time BSc F curriculum.

The faculty lists every subject of every programme on paged listing pages
(https://nik.uni-obuda.hu/targyleirasok/?tpage=N, and the English course
descriptions beside them). This script walks the listing pages at one request
per second, keeps the links whose subject code ends in HBNF (Computer Science
Engineering BSc, full-time, F curriculum), saves each subject page under
corpus/subjects/ and writes corpus/subjects/_index.json with the code, the
title, the language, the URL, the retrieval time, the size and the SHA-256
checksum of every page, so that the inventory (docs/sources.md) can list them.

Usage (from code/):
  python tools/collect_subjects.py            # Hungarian and English listings
  python tools/collect_subjects.py --dry-run  # list what would be fetched
"""
import datetime
import hashlib
import json
import pathlib
import re
import sys
import time
import urllib.parse

import requests
from bs4 import BeautifulSoup

ROOT = pathlib.Path(__file__).resolve().parents[1]
OUT = ROOT / "corpus" / "subjects"
UA = {"User-Agent": "Mozilla/5.0 (thesis source inventory; student of Obuda University NIK)"}
LISTINGS = {
    "hu": "https://nik.uni-obuda.hu/targyleirasok/?tpage={page}",
    "en": "https://nik.uni-obuda.hu/targyleirasok/en/course-descriptions/?tpage={page}",
}
CODE = re.compile(r"\(([A-Z]{5,7}[A-Z0-9]{3,5})\)\s*$")
DELAY = 1.0


def get(url):
    time.sleep(DELAY)
    r = requests.get(url, headers=UA, timeout=60)
    r.raise_for_status()
    return r


def listing_links(language):
    """Every (code, title, url) of the listing pages of one language."""
    found = {}
    page = 1
    while True:
        html = get(LISTINGS[language].format(page=page)).text
        soup = BeautifulSoup(html, "html.parser")
        links = [a for a in soup.find_all("a", href=True) if "/targyleirasok/" in a["href"] and "/tantargyak/" in a["href"]]
        if not links:
            break
        for a in links:
            text = re.sub(r"\s+", " ", a.get_text(" ", strip=True))
            m = CODE.search(text)
            if not m:
                continue
            code = m.group(1)
            url = urllib.parse.urljoin(LISTINGS[language].format(page=page), a["href"])
            if code.endswith("HBNF") and url not in found:
                found[url] = (code, text[: m.start()].strip())
        last = max((int(a.get_text(strip=True)) for a in soup.select("a") if a.get_text(strip=True).isdigit()), default=page)
        print(f"{language} listing page {page} of {last}: {len(found)} HBNF links so far", file=sys.stderr)
        if page >= last:
            break
        page += 1
    return found


def main():
    dry = "--dry-run" in sys.argv
    OUT.mkdir(parents=True, exist_ok=True)
    index = []
    for language in ("hu", "en"):
        for url, (code, title) in listing_links(language).items():
            slug = url.rstrip("/").rsplit("/", 1)[-1]
            name = f"{code}-{language}-{slug}.html"
            if dry:
                print(code, language, title, url)
                continue
            r = get(url)
            path = OUT / name
            path.write_bytes(r.content)
            index.append({
                "code": code, "title": title, "language": language, "url": url, "file": name,
                "retrieved": datetime.datetime.now().strftime("%Y-%m-%d %H:%M"),
                "last_modified": r.headers.get("last-modified", ""),
                "bytes": len(r.content), "sha256": hashlib.sha256(r.content).hexdigest(),
            })
            print(f"saved {name}", file=sys.stderr)
    if not dry:
        (OUT / "_index.json").write_text(json.dumps(index, indent=1, ensure_ascii=False), encoding="utf-8")
        print(f"{len(index)} subject pages saved under {OUT}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
