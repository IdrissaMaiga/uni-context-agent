# Snapshot freeze

Frozen on 2026-10-15 by `code/tools/freeze_snapshot.py`, after `code/tools/check_snapshot.py --remote` passed (local checksums, the documents on the sites unchanged, every marked unit found at its block).

- Snapshot checksum (SHA-256 over the sorted lines "<sha256>  <path>" of `corpus/snapshot-manifest.json`): `9c5e1802904a1be4ff14144ca36436fa7493db3414bb7b3a1891a2b3482bd76c`
- Documents: 14 (S01 to S14 of `docs/sources.md`), and 89 subject description pages (one per subject code, chosen by `code/tools/select_subjects.py`)
- Block dump `snapshot-2026-10-12.jsonl`: 9783 blocks, SHA-256 `52f3cd20121da75edf34dfba34c58759b17c2b6db0ed60002ae9bb6cd3ac1895`
- Block dump `subjects-2026-10-14.jsonl`: 416 blocks, SHA-256 `13f94232a34cbc7c54f02c71c05b1f3861adc7d41354c53f8163184d9edf4bc1`

From this date the evaluation uses these files only. A later change of a document on the sites enters the deployed knowledge base through the source registry and does not change the snapshot.
