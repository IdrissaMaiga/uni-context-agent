"""Choose one subject description page per subject code for the snapshot.

The catalogue often holds several pages under one code: copies made for later
semesters (WordPress gives a repeated slug the suffix -2, -3, ...), variants
marked "(VK)", and now and then a page of another subject filed under the code.
The pages carry no date, so the snapshot keeps, for each code and language:
  1. only pages whose title matches the curriculum's title of the code (S05,
     else S06; footnote marks ignored, small variants accepted), or, for a
     code outside the curriculum, the title most of its pages carry;
  2. no "(VK)" variant, unless the code has nothing else;
  3. of what remains, the page with the highest slug suffix, the newest copy.
The choice is written to corpus/subjects/_snapshot.json with the reason for
every page left out, so the student can override a single code by hand.

Usage (from code/):  python tools/select_subjects.py
"""
import collections
import difflib
import json
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
SUBJECTS = ROOT / "corpus" / "subjects"
DUMP = sorted((ROOT / "corpus" / "dump").glob("snapshot-*.jsonl"))[0]
CURRICULA = ("tanterv-minf-bsc-nappali-f.pdf", "tanterv-minf-bsc-nappali-f.xlsx")


def norm(title):
    return re.sub(r"\s+", " ", title.replace("*", "")).strip().casefold()


def curriculum_titles():
    titles = {}
    for line in DUMP.open(encoding="utf-8"):
        block = json.loads(line)
        if block["document"] not in CURRICULA or block["type"] != "table_row":
            continue
        cells = [c.strip() for c in block["text"].split("|")]
        for i, cell in enumerate(cells[:-1]):
            if re.fullmatch(r"[A-Z][A-Z0-9]{5,11}", cell) and cells[i + 1]:
                titles.setdefault(cell, cells[i + 1])  # the PDF comes first
    return titles


def same_title(title, want):
    """Equal, one a prefix of the other (a specialisation or a suffix such as
    -SLG), or the same words with a small change (similarity of 0.8 or more)."""
    return (title == want or title.startswith(want) or want.startswith(title)
            or difflib.SequenceMatcher(None, title, want).ratio() >= 0.8)


def suffix(url):
    m = re.search(r"-(\d+)/?$", url)
    return int(m.group(1)) if m else 1


def main():
    index = json.loads((SUBJECTS / "_index.json").read_text(encoding="utf-8"))
    titles = curriculum_titles()
    groups = collections.defaultdict(list)
    for page in index:
        groups[(page["code"], page["language"])].append(page)
    kept, left_out = [], []
    for (code, language), pages in sorted(groups.items()):
        if code in titles and language == "hu":
            want = norm(titles[code])
        else:
            want = collections.Counter(norm(p["title"]) for p in pages if "(vk)" not in norm(p["title"])).most_common(1)
            want = want[0][0] if want else None
        candidates = []
        for p in pages:
            t = norm(p["title"])
            if "(vk)" in t:
                left_out.append({**p, "reason": "VK variant"})
            elif want is not None and not same_title(t, want):
                left_out.append({**p, "reason": f"title differs from '{want}'"})
            else:
                candidates.append(p)
        if not candidates:  # a code with only VK variants keeps the newest of them
            candidates = [p for p in pages if "(vk)" in norm(p["title"])]
            left_out = [p for p in left_out if p not in [{**c, "reason": "VK variant"} for c in candidates]]
        if not candidates:
            continue
        candidates.sort(key=lambda p: suffix(p["url"]))
        kept.append(candidates[-1])
        left_out += [{**p, "reason": "older copy"} for p in candidates[:-1]]
    out = {"kept": kept, "left_out": left_out}
    (SUBJECTS / "_snapshot.json").write_text(json.dumps(out, indent=1, ensure_ascii=False), encoding="utf-8")
    reasons = collections.Counter(p["reason"].split(" from")[0] for p in left_out)
    print(f"{len(kept)} pages kept for {len({p['code'] for p in kept})} codes; left out: {dict(reasons)}")
    missing = sorted(c for c in titles if c not in {p['code'] for p in kept})
    print(f"curriculum codes without a kept page: {len(missing)} of {len(titles)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
