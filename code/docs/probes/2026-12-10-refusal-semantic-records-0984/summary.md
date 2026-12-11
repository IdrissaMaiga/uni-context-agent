# Answer probe refusal-semantic-records-0984

Run on 2026-12-10 with docs/probes/refusal-questions-2026-12-09.jsonl. Retrieval: semantic-512-records with qwen3_4b, dense, N = 30, k = 10, budget 3000 tokens, reranking on, evidence threshold 0.7485103791985693; chat additions: upcoming documents on, language preference context; cross-lingual query on. Generator z-ai/glm-5.3-flash on near-ai/fp8,inceptron/fp8 in order. Judge google/gemma-4-31b-it pinned to parasail/fp8, temperature 0.
Every question went through the chat's answer pipeline in process, without a Neptun link, profile or history.

| Group | Questions | correct | partially_correct | wrong | wrongly_refused | correctly_refused | unparsed | retrieval_miss | cross_lingual_miss | gate_or_refusal_error | generation_error | error | ungraded |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| probe | 20 | 0 | 0 | 0 | 0 | 20 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |

| Language | Questions | correct | partially_correct | wrong | wrongly_refused | correctly_refused | unparsed | retrieval_miss | cross_lingual_miss | gate_or_refusal_error | generation_error | error | ungraded |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| probe en | 10 | 0 | 0 | 0 | 0 | 10 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| probe hu | 10 | 0 | 0 | 0 | 0 | 10 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |

| Document type | Questions | correct | partially_correct | wrong | wrongly_refused | correctly_refused | unparsed | retrieval_miss | cross_lingual_miss | gate_or_refusal_error | generation_error | error | ungraded |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| administrative_processes | 5 | 0 | 0 | 0 | 0 | 5 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| courses | 6 | 0 | 0 | 0 | 0 | 6 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| deadlines | 6 | 0 | 0 | 0 | 0 | 6 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| requirements | 3 | 0 | 0 | 0 | 0 | 3 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |

| Trait | Questions | correct | partially_correct | wrong | wrongly_refused | correctly_refused | unparsed | retrieval_miss | cross_lingual_miss | gate_or_refusal_error | generation_error | error | ungraded |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| cross_lingual | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| date | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| near_miss | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| number | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| table | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| two_facts | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |

Expected source in the context for 0 of 0 answerable questions. Median latency 3614 ms.
Cost: generation USD 0.0022, judge USD 0.0000, total USD 0.0022 (query embeddings not counted, about USD 0.00001).

## Failures

| Id | Language | Outcome | Grade | Stage | Expected source (best rank, drop reason) | Judge reason |
|---|---|---|---|---|---|---|
