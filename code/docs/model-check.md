# Model check through OpenRouter

Run on 2 October 2026 with the routing policy `provider: {"data_collection": "deny", "zdr": true}` on every request. Sample: 10 public passages (4 Hungarian, 6 English) and 5 questions, kept in `code/docs/model-check-reference.json` with the passage vectors of each model.

## Embedding models

| Model | HTTP | Provider | Dimensions | Vector length | Tokens (10 passages) | Latency | Tokens per second | Price (USD per million tokens) | Cost of this call (USD) | Own passage ranked first |
|---|---|---|---|---|---|---|---|---|---|---|
| `intfloat/multilingual-e5-large` | 200 | DeepInfra | 1024 | 1.0000 to 1.0000 | 871 | 12.7 s | 69 | 0.01 | 0.000009 (by list price) | 5 of 5 (ranks [1, 1, 1, 1, 1]) |
| `baai/bge-m3` | 200 | Parasail | 1024 | 1.0000 to 1.0000 | 851 | 0.71 s | 1206 | 0.01 | 0.000009 (by list price) | 5 of 5 (ranks [1, 1, 1, 1, 1]) |
| `qwen/qwen3-embedding-4b` | 200 | DeepInfra | 2560 | 1.0000 to 1.0000 | 1121 | 1.19 s | 942 | 0.02 | 0.000022 (by list price) | 4 of 5 (ranks [2, 1, 1, 1, 1]) |

multilingual-e5-large repeated twice right after the table: 11.17 s and 1.56 s for the same 10 passages (871 tokens), so the endpoint warms up over its first calls and the 12.7 s above is not its steady latency; the dedicated session of week 11 repeats every query.

Qwen3-Embedding-4B with `dimensions: 1024`: HTTP 200, 1024 dimensions returned.

## Reranker

`qwen/qwen3-reranker-8b`: HTTP [200, 200, 200, 200, 200], provider Fireworks, own passage ranked [1, 1, 1, 1, 1] for the five questions, latency [0.41, 0.52, 0.36, 0.34, 0.32] s per call of 10 documents, search units [None, None, None, None, None], recorded cost of the last call USD 0.0004024.

Every request above carried the routing policy, so a status 200 means that a zero-data-retention endpoint served it. Latency is one measurement from the development laptop and includes the network; the dedicated latency session repeats each query five times (`evaluation-method.md`, section 5).
