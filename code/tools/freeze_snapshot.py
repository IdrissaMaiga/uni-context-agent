"""Freeze the snapshot: record every file of it with its SHA-256 checksum.

The snapshot is the 14 documents of corpus/_downloads.json, the subject pages
chosen in corpus/subjects/_snapshot.json, and their block dumps in
corpus/dump/. The script first runs the checks of check_snapshot.py (local
files, the documents on the sites, the marked units), stops if any fails,
and then writes:
  corpus/snapshot-manifest.json   every file with its size and checksum
  docs/snapshot-freeze.md         the freeze record: date, figures, and the
                                  snapshot checksum (SHA-256 over the sorted
                                  lines "<sha256>  <path>" of the manifest)

Usage (from code/):
  python tools/freeze_snapshot.py            # check, then freeze
  python tools/freeze_snapshot.py --dry-run  # check and print, write nothing
"""
import datetime
import hashlib
import json
import pathlib
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
CORPUS = ROOT / "corpus"


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main():
    dry = "--dry-run" in sys.argv
    check = subprocess.run([sys.executable, str(ROOT / "tools" / "check_snapshot.py"), "--remote"])
    if check.returncode:
        print("checks failed: nothing frozen", file=sys.stderr)
        return 1
    downloads = json.loads((CORPUS / "_downloads.json").read_text(encoding="utf-8"))
    subjects = json.loads((CORPUS / "subjects" / "_snapshot.json").read_text(encoding="utf-8"))["kept"]
    dumps = [sorted((CORPUS / "dump").glob("snapshot-*.jsonl"))[-1], sorted((CORPUS / "dump").glob("subjects-*.jsonl"))[-1]]
    paths = [CORPUS / d["file"] for d in downloads] + [CORPUS / "subjects" / s["file"] for s in subjects] + dumps
    files = [{"path": p.relative_to(ROOT).as_posix(), "bytes": p.stat().st_size, "sha256": sha(p)} for p in paths]
    lines = "".join(f"{f['sha256']}  {f['path']}\n" for f in sorted(files, key=lambda f: f["path"]))
    total = hashlib.sha256(lines.encode("utf-8")).hexdigest()
    blocks = {d.name: sum(1 for _ in d.open(encoding="utf-8")) for d in dumps}
    today = datetime.date.today().isoformat()
    manifest = {"frozen": today, "snapshot_sha256": total, "files": files}
    record = (
        "# Snapshot freeze\n\n"
        f"Frozen on {today} by `code/tools/freeze_snapshot.py`, after `code/tools/check_snapshot.py --remote` passed "
        "(local checksums, the documents on the sites unchanged, every marked unit found at its block).\n\n"
        f"- Snapshot checksum (SHA-256 over the sorted lines \"<sha256>  <path>\" of `corpus/snapshot-manifest.json`): `{total}`\n"
        f"- Documents: {len(downloads)} (S01 to S14 of `docs/sources.md`), and {len(subjects)} subject description pages "
        "(one per subject code, chosen by `code/tools/select_subjects.py`)\n"
        + "".join(f"- Block dump `{name}`: {n} blocks, SHA-256 `{sha(CORPUS / 'dump' / name)}`\n" for name, n in blocks.items())
        + "\nFrom this date the evaluation uses these files only. A later change of a document on the sites enters the "
        "deployed knowledge base through the source registry and does not change the snapshot.\n"
    )
    if dry:
        print(record)
        return 0
    (CORPUS / "snapshot-manifest.json").write_text(json.dumps(manifest, indent=1), encoding="utf-8")
    (ROOT / "docs" / "snapshot-freeze.md").write_text(record, encoding="utf-8")
    print(f"frozen: {total}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
