# BGE-M3 queries through DeepInfra

The embedding configuration `bge_m3` pins its query embeddings to Parasail, the provider that embedded its passages. On 11 Dec 2026 Parasail answered every request with HTTP 429 ("The engine is currently overloaded") for more than an hour, and OpenRouter listed no uptime for it, while DeepInfra served the same model. The two BGE-M3 runs on the 22 development questions were therefore made with the queries embedded by DeepInfra (`evaluate run --embedding-provider DeepInfra`, recorded in each manifest).

Check that the provider makes no difference: the same two configurations were also run through DeepInfra on the 58 evaluation questions and compared with the recorded Parasail runs (`docs/runs/stage2/fixed-384-0-bge_m3-dense` and `-hybrid`), question by question.

| Method | Questions | Same metrics (all seven) | Same context | Same ranked list | Largest difference of the best cosine |
|---|---|---|---|---|---|
| Dense | 58 | 58 | 57 | 41 | 0.00017 |
| Hybrid | 58 | 58 | 55 | 41 | 0.00017 |

Every metric of every question is identical, and so are the means (dense Recall@budget 0.688, Recall@5 0.667; hybrid 0.656 and 0.604). The ranked lists differ only where two chunks score within 0.0002 of each other. The runs on all questions (`all-questions/model/fixed-384-0-bge_m3-*`) therefore join the two DeepInfra runs, so that one provider served every query of each joined run.
