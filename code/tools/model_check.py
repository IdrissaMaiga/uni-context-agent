"""Model check through OpenRouter (architecture note, Section 5.5).

Embeds the ten public sample passages and the five questions of
code/docs/model-check-reference.json with each embedding model, under the routing
policy of the design (data_collection deny, zdr true), and reranks the passages
for each question with the reranker. Records, per model: HTTP status, the
upstream provider, dimensions, vector length, tokens, price, latency and whether
each question scores its own passage first. Writes code/docs/model-check.md and
stores the passage vectors in the reference file for the later equivalence check.

Usage (from the project root, with OPENROUTER_API_KEY in code/.env):
  python code/tools/model_check.py
"""
import datetime as dt
import json
import math
import pathlib
import sys
import time

import requests
from dotenv import dotenv_values

ROOT = pathlib.Path(__file__).resolve().parents[2]
REF = ROOT / "code" / "docs" / "model-check-reference.json"
OUT = ROOT / "code" / "docs" / "model-check.md"
API = "https://openrouter.ai/api/v1"
POLICY = {"data_collection": "deny", "zdr": True}

EMBEDDERS = [
    {"id": "intfloat/multilingual-e5-large", "passage": "passage: ", "query": "query: ", "usd_per_m": 0.01},
    {"id": "baai/bge-m3", "passage": "", "query": "", "usd_per_m": 0.01},
    {"id": "qwen/qwen3-embedding-4b", "passage": "",
     "query": "Instruct: Given a question from a university student, retrieve the passage of the university's documents that answers it\nQuery: ",
     "usd_per_m": 0.02},
]
RERANKER = "qwen/qwen3-reranker-8b"


def post(path, body, key):
    t0 = time.perf_counter()
    r = requests.post(f"{API}{path}", json=body, headers={"Authorization": f"Bearer {key}"}, timeout=180)
    return r, time.perf_counter() - t0


def generation(gen_id, key):
    """Cost and provider of one request from OpenRouter's generation record, when it exists."""
    for _ in range(4):
        time.sleep(1.5)
        r = requests.get(f"{API}/generation", params={"id": gen_id}, headers={"Authorization": f"Bearer {key}"}, timeout=60)
        if r.status_code == 200:
            return r.json().get("data", {})
    return {}


def cosine(a, b):
    return sum(x * y for x, y in zip(a, b)) / (math.sqrt(sum(x * x for x in a)) * math.sqrt(sum(y * y for y in b)))


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    key = dotenv_values(ROOT / "code" / ".env").get("OPENROUTER_API_KEY")
    if not key:
        sys.exit("OPENROUTER_API_KEY is not in code/.env")
    ref = json.loads(REF.read_text(encoding="utf-8"))
    passages, questions = ref["passages"], ref["questions"]
    texts = [p["text"] for p in passages]
    today = dt.date.today()
    report = [f"# Model check through OpenRouter\n\nRun on {today.day} {today.strftime('%B %Y')} with the routing policy "
              f"`provider: {json.dumps(POLICY)}` on every request. Sample: {len(passages)} public passages "
              f"({sum(p['lang'] == 'hu' for p in passages)} Hungarian, {sum(p['lang'] == 'en' for p in passages)} English) and "
              f"{len(questions)} questions, kept in `code/docs/model-check-reference.json` with the passage vectors of each model.\n"]
    summary = []
    ref["vectors"] = {}

    for m in EMBEDDERS:
        row = {"model": m["id"]}
        r, secs = post("/embeddings", {"model": m["id"], "input": [m["passage"] + t for t in texts], "provider": POLICY}, key)
        row["status"] = r.status_code
        if r.status_code != 200:
            row["error"] = r.text[:300]
            summary.append(row)
            continue
        body = r.json()
        vecs = [d["embedding"] for d in sorted(body["data"], key=lambda d: d["index"])]
        usage = body.get("usage", {})
        tokens = usage.get("prompt_tokens") or usage.get("total_tokens")
        row.update(dims=len(vecs[0]), tokens=tokens, latency_s=round(secs, 2),
                   norms=f"{min(math.sqrt(sum(x*x for x in v)) for v in vecs):.4f} to {max(math.sqrt(sum(x*x for x in v)) for v in vecs):.4f}",
                   provider=body.get("provider") or "", gen_id=body.get("id") or "",
                   usd_by_price=(tokens or 0) / 1e6 * m["usd_per_m"], tokens_per_s=round((tokens or 0) / secs) if tokens else None)
        gen = generation(row["gen_id"], key) if row["gen_id"] else {}
        if gen:
            row["provider"] = gen.get("provider_name") or row["provider"]
            row["usd_recorded"] = gen.get("total_cost")
            row["latency_recorded_ms"] = gen.get("latency")
        # questions
        rq, secs_q = post("/embeddings", {"model": m["id"], "input": [m["query"] + q["text"] for q in questions], "provider": POLICY}, key)
        if rq.status_code == 200:
            qvecs = [d["embedding"] for d in sorted(rq.json()["data"], key=lambda d: d["index"])]
            ranks = []
            for q, qv in zip(questions, qvecs):
                sims = sorted(((cosine(qv, pv), p["id"]) for p, pv in zip(passages, vecs)), reverse=True)
                ranks.append(1 + [pid for _, pid in sims].index(q["passage_id"]))
            row["own_passage_rank"] = ranks
            row["query_latency_s"] = round(secs_q, 2)
        else:
            row["own_passage_rank"] = f"query call failed: HTTP {rq.status_code} {rq.text[:200]}"
        ref["vectors"][m["id"]] = {"dims": row["dims"], "passage_prefix": m["passage"], "query_prefix": m["query"],
                                   "provider": row["provider"], "date": today.isoformat(),
                                   "passages": {p["id"]: [round(x, 6) for x in v] for p, v in zip(passages, vecs)}}
        summary.append(row)
        print(f"{m['id']}: HTTP {r.status_code}, {row.get('dims')} dims, provider {row.get('provider')!r}, {tokens} tokens in {secs:.2f} s, own passage ranks {row.get('own_passage_rank')}")

    # MRL: does the Qwen3 endpoint honour a smaller dimension?
    r, _ = post("/embeddings", {"model": "qwen/qwen3-embedding-4b", "input": [texts[0]], "dimensions": 1024, "provider": POLICY}, key)
    mrl = f"HTTP {r.status_code}, " + (f"{len(r.json()['data'][0]['embedding'])} dimensions returned" if r.status_code == 200 else r.text[:200])
    print("qwen3 with dimensions=1024:", mrl)

    # reranker
    rr = {"model": RERANKER, "ranks": [], "latency_s": [], "status": [], "provider": "", "search_units": []}
    for q in questions:
        r, secs = post("/rerank", {"model": RERANKER, "query": q["text"], "documents": texts, "top_n": len(texts), "provider": POLICY}, key)
        rr["status"].append(r.status_code)
        rr["latency_s"].append(round(secs, 2))
        if r.status_code != 200:
            rr["ranks"].append(f"HTTP {r.status_code} {r.text[:200]}")
            continue
        body = r.json()
        order = [passages[res["index"]]["id"] for res in body["results"]]
        rr["ranks"].append(1 + order.index(q["passage_id"]))
        rr["provider"] = body.get("provider") or rr["provider"]
        rr["search_units"].append((body.get("usage") or {}).get("search_units"))
        rr["gen_id"] = body.get("id", "")
    gen = generation(rr.get("gen_id", ""), key) if rr.get("gen_id") else {}
    if gen:
        rr["usd_recorded_last_call"] = gen.get("total_cost")
        rr["provider"] = gen.get("provider_name") or rr["provider"]
    print(f"{RERANKER}: statuses {rr['status']}, provider {rr['provider']!r}, own passage ranks {rr['ranks']}, latency {rr['latency_s']} s")

    # report
    report.append("\n## Embedding models\n\n| Model | HTTP | Provider | Dimensions | Vector length | Tokens (10 passages) | Latency | Tokens per second | Price (USD per million tokens) | Cost of this call (USD) | Own passage ranked first |\n|---|---|---|---|---|---|---|---|---|---|---|\n")
    for row, m in zip(summary, EMBEDDERS):
        if row["status"] != 200:
            report.append(f"| `{row['model']}` | {row['status']} | | | | | | | | | error: {row.get('error', '')} |\n")
            continue
        ranks = row.get("own_passage_rank")
        first = f"{sum(1 for x in ranks if x == 1)} of {len(ranks)} (ranks {ranks})" if isinstance(ranks, list) else ranks
        cost = row.get("usd_recorded")
        cost_s = f"{cost:.6f} (recorded)" if isinstance(cost, (int, float)) else f"{row['usd_by_price']:.6f} (by list price)"
        report.append(f"| `{row['model']}` | 200 | {row['provider'] or 'not reported'} | {row['dims']} | {row['norms']} | {row['tokens']} | {row['latency_s']} s | {row['tokens_per_s']} | {m['usd_per_m']} | {cost_s} | {first} |\n")
    report.append(f"\nQwen3-Embedding-4B with `dimensions: 1024`: {mrl}.\n")
    report.append(f"\n## Reranker\n\n`{RERANKER}`: HTTP {rr['status']}, provider {rr['provider'] or 'not reported'}, own passage ranked {rr['ranks']} for the five questions, "
                  f"latency {rr['latency_s']} s per call of {len(texts)} documents, search units {rr['search_units']}"
                  + (f", recorded cost of the last call USD {rr['usd_recorded_last_call']}" if "usd_recorded_last_call" in rr else "") + ".\n")
    report.append("\nEvery request above carried the routing policy, so a status 200 means that a zero-data-retention endpoint served it. "
                  "Latency is one measurement from the development laptop and includes the network; the dedicated latency session of week 10 repeats each query five times.\n")
    OUT.write_text("".join(report), encoding="utf-8")
    REF.write_text(json.dumps(ref, ensure_ascii=False, indent=1), encoding="utf-8")
    print("written", OUT, "and", REF)


if __name__ == "__main__":
    main()
