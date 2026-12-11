"""Check the drafted evaluation questions against the frozen block dumps.

Reads docs/question-drafts.md and the two frozen dumps
(corpus/dump/snapshot-2026-10-12.jsonl, corpus/dump/subjects-2026-10-14.jsonl)
and checks:
  1. units: every quoted marked unit is found in the block it records, by
     string search in the normalised text (the normalisation of
     check_snapshot.py); a table row quoted with its empty cells left out
     (rule 11) is compared cell by cell;
  2. refusals: every recorded search term is run again over both dumps
     (case-insensitive regular expression on the normalised block text), and
     the number of matching blocks must equal the recorded number;
  3. counts: questions per set and language, pairs per primary kind, language
     stratum, format and document, against the targets of the guideline (docs/question-set.md,
     rules 4 and 6).

The five pilot pairs (SQ1 to SQ5) are counted from the table in section 2 of
question-drafts.md; their marked units are checked by check_snapshot.py.

Usage (from code/):
  python tools/check_questions.py
  python tools/check_questions.py --search "regex"   # list the blocks a term hits
"""
import collections
import json
import pathlib
import re
import sys
import unicodedata

ROOT = pathlib.Path(__file__).resolve().parents[1]
DUMPS = [ROOT / "corpus" / "dump" / "snapshot-2026-10-12.jsonl",
         ROOT / "corpus" / "dump" / "subjects-2026-10-14.jsonl"]
DRAFTS = ROOT / "docs" / "question-drafts.md"

# document id -> (dump document name, language, format, cap family)
DOCS = {
    "S01": ("hkr-hu.pdf", "HU", "PDF", "S01/S02"),
    "S02": ("hkr-en.pdf", "EN", "PDF", "S01/S02"),
    "S03": ("tanev-rendje-2026-2027-1.pdf", "HU", "PDF", "S03"),
    "S04": ("tanev-rendje-2026-2027-2.pdf", "HU", "PDF", "S04"),
    "S05": ("tanterv-minf-bsc-nappali-f.pdf", "HU", "PDF", "S05"),
    "S06": ("tanterv-minf-bsc-nappali-f.xlsx", "HU", "XLSX", "S06"),
    "S07": ("ekvivalencia-e-f.pdf", "HU", "PDF", "S07"),
    "S08": ("szakdolgozat-tajekoztato-hu.pdf", "HU", "PDF", "S08/S09"),
    "S09": ("thesis-guide-en.pdf", "EN", "PDF", "S08/S09"),
    "S10": ("golyaknak-2026-osz.html", "HU", "HTML", "S10/S11"),
    "S11": ("for-newly-admitted-2026.html", "EN", "HTML", "S10/S11"),
    "S12": ("tanulmanyi-ugyek.html", "HU", "HTML", "S12"),
    "S13": ("study-administration.html", "EN", "HTML", "S13"),
    "S14": ("szakmai-gyakorlat.html", "HU", "HTML", "S14"),
}
KIND_TARGET = sorted([7, 7, 8, 8])
CAP = 4
PAIRS, REFUSALS, PER_LANGUAGE = 30, 20, 10
EVAL_PAIRS, DEV_PAIRS, QUOTA = 24, 6, 10


def norm(text):
    text = unicodedata.normalize("NFC", text)
    text = text.replace("–", "-").replace("‑", "-").replace(" ", " ")
    return re.sub(r"\s+", " ", text).strip().lower()


def load_blocks():
    blocks = {}
    for path in DUMPS:
        for line in path.open(encoding="utf-8"):
            b = json.loads(line)
            blocks[(b["document"], b["block"])] = b
    return blocks


def resolve(doc_id, names):
    """Return (dump name, language, format, cap family) for S01..S14 or SUB:<code>-<lang>."""
    if doc_id in DOCS:
        return DOCS[doc_id]
    m = re.fullmatch(r"SUB:([A-Z0-9]+)-(hu|en)", doc_id)
    if not m:
        raise ValueError(f"unknown document id {doc_id}")
    prefix = f"{m.group(1)}-{m.group(2)}-"
    hits = [n for n in names if n.startswith(prefix)]
    if len(hits) != 1:
        raise ValueError(f"{doc_id}: {len(hits)} subject pages match")
    return hits[0], m.group(2).upper(), "subject page", f"SUB:{m.group(1)}"


def unit_found(quote, block):
    q, t = norm(quote), norm(block["text"])
    if q in t:
        return True
    if " | " in quote:
        cells = [c for c in (norm(c) for c in block["text"].split(" | ")) if c]
        return " | ".join(cells) == " | ".join(norm(c) for c in quote.split(" | "))
    return False


def count_hits(pattern, blocks):
    rx = re.compile(pattern, re.I)
    return [(d, n) for (d, n), b in blocks.items() if rx.search(norm(b["text"]))]


def parse(text):
    pilots, pairs, refusals = [], [], []
    current = None
    section = None
    for line in text.splitlines():
        if line.startswith("## "):
            section = line
            current = None
            continue
        m = re.match(r"^### (P\d\d|R\d\d)\b", line)
        if m:
            current = {"id": m.group(1), "questions": [], "units": [], "searches": [], "fields": {}}
            (pairs if m.group(1).startswith("P") else refusals).append(current)
            continue
        if section and section.startswith("## 2.") and line.startswith("| SQ"):
            cells = [c.strip() for c in line.strip("|").split("|")]
            pilots.append({"id": cells[0], "kind": cells[1], "docs": cells[2].split(", "),
                           "both": cells[3] == "both", "hu": cells[4], "en": cells[5]})
            continue
        if current is None:
            continue
        m = re.match(r'^\s*- Unit: (\S+) \| (.+?) \| block (\d+) \| group (\w+) \| "(.*)"\s*$', line)
        if m:
            current["units"].append({"doc": m.group(1), "where": m.group(2), "block": int(m.group(3)),
                                     "group": m.group(4), "quote": m.group(5)})
            continue
        m = re.match(r"^\s*- Search: `(.+?)` (\d+) hits?\b", line)
        if m:
            current["searches"].append((m.group(1), int(m.group(2))))
            continue
        m = re.match(r"^- (P\d\d-(HU|EN)) \(answerable, pair (P\d\d), (HU|EN), ([a-z ]+)\): (.+)$", line)
        if m:
            current["questions"].append({"id": m.group(1), "lang": m.group(4), "kind": m.group(5),
                                         "pair": m.group(3), "text": m.group(6)})
            continue
        m = re.match(r"^- Set: (refusal); Language: (HU|EN)$", line)
        if m:
            current["fields"]["Set"], current["fields"]["Language"] = m.group(1), m.group(2)
            continue
        m = re.match(r"^- (Primary kind|Near-miss documents|Topic kind): (.+)$", line)
        if m:
            current["fields"][m.group(1)] = m.group(2).strip()
    return pilots, pairs, refusals


def table(title, rows, header=("", "count", "target", "")):
    print(f"\n{title}")
    width = max(len(str(r[0])) for r in rows + [header])
    print(f"  {header[0]:{width}}  {header[1]:>5}  {header[2]:>8}")
    for r in rows:
        print(f"  {str(r[0]):{width}}  {r[1]:>5}  {str(r[2]):>8}  {r[3]}")


def main():
    blocks = load_blocks()
    names = {d for d, _ in blocks}
    if "--search" in sys.argv:
        pattern = sys.argv[sys.argv.index("--search") + 1]
        hits = count_hits(pattern, blocks)
        print(f"{len(hits)} hit(s)")
        for d, n in sorted(hits):
            print(f"  {d} block {n}: {blocks[(d, n)]['text'][:160]}")
        return 0

    pilots, pairs, refusals = parse(DRAFTS.read_text(encoding="utf-8"))
    problems = 0

    print(f"1. Marked units in {', '.join(p.name for p in DUMPS)}")
    pair_info = []
    for p in pairs:
        langs, fams, fmts, docs = set(), set(), set(), set()
        groups = collections.defaultdict(set)
        if len(p["questions"]) != 2 or {q["lang"] for q in p["questions"]} != {"HU", "EN"}:
            print(f"BAD {p['id']}: needs one HU and one EN question")
            problems += 1
        if not p["units"]:
            print(f"BAD {p['id']}: no marked units")
            problems += 1
        for u in p["units"]:
            try:
                name, lang, fmt, fam = resolve(u["doc"], names)
            except ValueError as e:
                print(f"BAD {p['id']}: {e}")
                problems += 1
                continue
            block = blocks.get((name, u["block"]))
            ok = block is not None and unit_found(u["quote"], block)
            problems += not ok
            print(f"{'ok ' if ok else 'BAD'} {p['id']} {u['doc']:16} block {u['block']:>5} group {u['group']}  {u['quote'][:58]}")
            langs.add(lang)
            fams.add(fam)
            fmts.add(fmt)
            docs.add(u["doc"])
            groups[u["group"]].add(lang)
        kinds = {q["kind"] for q in p["questions"]}
        if len(kinds) != 1 or kinds != {p["fields"].get("Primary kind")}:
            print(f"BAD {p['id']}: primary kind differs between the record and its questions")
            problems += 1
        pair_info.append({"id": p["id"], "kind": p["fields"].get("Primary kind"), "both": langs == {"HU", "EN"},
                          "langs": langs, "fams": fams, "fmts": fmts, "docs": docs})
    for s in pilots:
        fams = {DOCS[d][3] for d in s["docs"]}
        fmts = {DOCS[d][2] for d in s["docs"]}
        langs = {DOCS[d][1] for d in s["docs"]}
        pair_info.append({"id": s["id"], "kind": s["kind"], "both": s["both"], "langs": langs,
                          "fams": fams, "fmts": fmts, "docs": set(s["docs"])})
        if s["both"] != (langs == {"HU", "EN"}):
            print(f"BAD {s['id']}: stratum does not follow from its documents")
            problems += 1

    print(f"\n2. Refusal searches over both dumps ({len(refusals)} questions)")
    for r in refusals:
        if not r["searches"]:
            print(f"BAD {r['id']}: no search terms recorded")
            problems += 1
        for pattern, recorded in r["searches"]:
            got = len(count_hits(pattern, blocks))
            ok = got == recorded
            problems += not ok
            print(f"{'ok ' if ok else 'BAD'} {r['id']} {pattern[:60]:62} recorded {recorded:>3}, found {got:>3}")

    print("\n3. Counts")
    n_pairs = len(pair_info)
    hu_ref = sum(r["fields"].get("Language") == "HU" for r in refusals)
    en_ref = sum(r["fields"].get("Language") == "EN" for r in refusals)
    rows = [("answerable pairs", n_pairs, PAIRS, ""), ("answerable questions", 2 * n_pairs, 2 * PAIRS, ""),
            ("refusal questions", len(refusals), REFUSALS, ""), ("  in Hungarian", hu_ref, PER_LANGUAGE, ""),
            ("  in English", en_ref, PER_LANGUAGE, ""), ("all questions", 2 * n_pairs + len(refusals), 80, "")]
    for r in rows:
        problems += r[1] != r[2]
    table("Sets", [(a, b, c, "ok" if b == c else "BAD") for a, b, c, _ in rows])

    kinds = collections.Counter(p["kind"] for p in pair_info)
    ok = sorted(kinds.values()) == KIND_TARGET and len(kinds) == 4
    problems += not ok
    table("Pairs per primary kind (target 7, 7, 8 and 8)",
          [(k, kinds[k], "7 or 8", "") for k in ("courses", "requirements", "deadlines", "administrative processes")]
          + [("together", sum(kinds.values()), "7,7,8,8", "ok" if ok else "BAD")])

    both = sum(p["both"] for p in pair_info)
    one = n_pairs - both
    # the development set takes DEV_PAIRS pairs; the quota needs QUOTA of each stratum among the EVAL_PAIRS left
    feasible = both >= QUOTA and one >= QUOTA and (both - QUOTA) + (one - QUOTA) >= DEV_PAIRS
    problems += not feasible
    stratum_q = collections.Counter()
    for p in pair_info:
        for lang in ("HU", "EN"):
            stratum_q[f"{lang} question, answer in its language" if lang in p["langs"] else "other-language-only"] += 1
    table("Language strata",
          [("pairs answered in both language versions", both, f">= {QUOTA}", ""),
           ("pairs answered in one language version", one, f">= {QUOTA}", ""),
           (f"quota reachable after a {DEV_PAIRS}-pair development draw", "", "",
            f"{'ok' if feasible else 'BAD'}: the draw takes at most {both - QUOTA} two-language and "
            f"{one - QUOTA} one-language pairs")]
          + [(k, v, "", "") for k, v in sorted(stratum_q.items())])
    if stratum_q["other-language-only"] < QUOTA:
        problems += 1

    fmts = collections.Counter(f for p in pair_info for f in p["fmts"])
    table("Pairs per format (a pair counts once for each format it marks)",
          [(f, fmts[f], "", "") for f in ("PDF", "XLSX", "HTML", "subject page")])
    missing = [f for f in ("PDF", "XLSX", "HTML", "subject page") if not fmts[f]]
    problems += bool(missing)

    fams = collections.Counter(f for p in pair_info for f in p["fams"])
    rows = [(f, fams[f], f"<= {CAP}", "ok" if fams[f] <= CAP else "BAD") for f in sorted(fams)]
    problems += sum(fams[f] > CAP for f in fams)
    table("Pairs per source document (language versions count as one; a pair counts for every document it marks)", rows)
    print(f"  distinct source documents: {len(fams)}; largest number of pairs from one document: {max(fams.values())}")

    ref_docs = collections.Counter(d for r in refusals for d in r["fields"].get("Near-miss documents", "").split(", ") if d)
    table("Refusal questions per near-miss document", [(d, ref_docs[d], "", "") for d in sorted(ref_docs)])

    print(f"\n{problems} problem(s)")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
