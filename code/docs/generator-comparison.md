# Generator comparison for the checkpoint of Thu 22 Oct 2026

Prepared on Fri 16 Oct 2026 for the student's choice of the hosted generator (architecture note, Sections 7.1 and 13, item 3). No model was called, the OpenRouter key was not used, and no question of the evaluation set was used. All figures come from public pages and public API listings, read on 16 Oct 2026; each table names its source. Prices and endpoints on OpenRouter change often, so the two listings of section 1 were read again on Thu 22 Oct before the choice was confirmed, and the changes are noted under the table of section 3.

Outcome, noted on Wed 21 Oct 2026 and completed on Thu 22 Oct 2026: the student took the recommendation of section 4 on Mon 19 Oct 2026, ahead of the checkpoint (`decision-log.md`), after the endpoint check of that day (`generator-check.md`): `z-ai/glm-5.3-flash` pinned to `inceptron/fp8` under the routing policy with fallbacks off, temperature 0 and a fixed seed, live on the public site since that night, with `near-ai/fp8` named second on Wed 21 Oct after a rate-limited session. The listings were read again on Thu 22 Oct at 12:27 (the note under the table of section 3): the gates and the ranking stand, and the one change is Inceptron's price, so on Thu 22 Oct the student put Near AI first by the cost rule of section 2 (`checkpoint-2026-10-22.md`, item 3): `GENERATOR_PROVIDER` is `near-ai/fp8,inceptron/fp8` since 12:56 that day.

## 1. Sources

| Id | Source | URL | Accessed |
|---|---|---|---|
| R1 | OpenRouter, public list of zero-data-retention endpoints (per endpoint: provider, tag, context, maximum output, prices, quantisation, supported parameters, tool choice, uptime) | https://openrouter.ai/api/v1/endpoints/zdr | 16 Oct 2026; again 22 Oct 2026 |
| R2 | OpenRouter, public model list (model id, Hugging Face id, creation date, description, supported parameters) | https://openrouter.ai/api/v1/models | 16 Oct 2026; again 22 Oct 2026 |
| R3 | OpenRouter documentation, zero data retention (the `zdr` preference routes only to ZDR endpoints; R1 is the programmatic list and is updated when a provider's policy changes) | https://openrouter.ai/docs/features/zdr | 16 Oct 2026 |
| R4 | OpenRouter documentation, provider routing (`data_collection: "deny"`, `zdr`, `only`, `order`, `allow_fallbacks`, `quantizations`, `require_parameters`; a full slug such as `google-vertex/eu` pins one endpoint or region) | https://openrouter.ai/docs/features/provider-routing | 16 Oct 2026 |
| R5 | EuroEval, Hungarian leaderboard, generative models (rank, rank score, hallucination rate, and the Hungarian datasets HuSST, Szeged NER, ScaLA-hu, MultiWikiQA-hu, HunSum, INCLUDE-hu, WinoGrande-hu) | https://euroeval.com/leaderboards/hungarian | 16 Oct 2026 |
| R6 | Hugging Face model API, licence and parameter count of the open-weight candidates (`https://huggingface.co/api/models/<repository>`) | https://huggingface.co/api/models/zai-org/GLM-5.3-Flash, .../google/gemma-4-31B-it, .../Qwen/Qwen3.8-27B, .../Qwen/Qwen3.6-27B, .../deepseek-ai/DeepSeek-V4.1-Flash | 16 Oct 2026 |

Notes on R5. A lower rank score is better, and the leaderboard groups models whose scores it does not separate under the same rank number. Open-weight models are evaluated few-shot by default; models served only through an API appear as "zero-shot". "(val)" marks results on the validation splits. MultiWikiQA-hu is the reading-comprehension task, the closest of the seven to answering from retrieved context. R5 measures Hungarian language ability, not tool calling.

Tool calling. No tool-calling benchmark found on 16 Oct 2026 covers all the candidates, so the comparison takes the endpoint's declared support from R1 (the `tools` parameter and the `tool_choice` modes) as the evidence, and the quality of tool use is measured where the design measures it: on the ten personal-form questions in week 11, against the bar of at least eight correct.

## 2. Criteria and how they are read

The design names the criteria (architecture note, Section 7.1): tool calling, Hungarian support in published evaluations, context length, price, and an endpoint on OpenRouter that meets the routing policy of Section 7.7 (`data_collection: "deny"`, `zdr: true`, a pinned upstream provider). Open weights are preferred where the other criteria are equal. They are applied here as follows.

Gates (a candidate must pass all of them):

- G1, routing: at least one endpoint in R1 (zero data retention), which can be pinned by its full slug with fallbacks off (R4).
- G2, tool calling: that endpoint accepts `tools` with `tool_choice: "auto"` (R1).
- G3, Hungarian: a published Hungarian evaluation exists (R5), and the model's best entry is within the first five ranks of the Hungarian generative leaderboard.
- G4, context: at least 32,768 tokens. A request holds the system prompt, the 3,000-token context, the six-turn window, the profile block, the six tool definitions and up to three tool results, well under 16,000 tokens.
- G5, deterministic settings: the endpoint accepts `temperature` and `seed`, because Section 7.1 fixes the temperature at zero and the seeds, and states both as verifiable.

Ranking of the candidates that pass: first by the R5 rank of the model's best entry; within one rank, open weights first; then by the estimated cost per answer at the pinned endpoint. An EU endpoint is recorded but is not a gate, because Section 7.7 states that requests may be processed outside the European Union and recommends in-region processing for later (Section 14).

Price is read as cost per answer, on two stated request shapes: a document answer of about 4,500 input and 350 output tokens, and a personal answer with one tool call of about 9,500 input and 400 output tokens over two model steps. Reasoning tokens are not included: the generator is configured with reasoning off or at the lowest effort the endpoint allows, and week 11 measures what it then costs and how long it takes. At these prices the user acceptance test (a few dozen answers) costs under USD 1 on every candidate, so price separates candidates only when the rest is equal.

## 3. Candidates

The table lists the models that pass G1 and G2 and have a Hungarian entry in R5 near the top, plus the EU options. One endpoint is named per model: the one the configuration would pin (fp8 or better, `temperature` and `seed` accepted, the highest uptime among those). Prices are USD per million tokens at that endpoint (R1). Cost columns are USD per 1,000 answers on the shapes of section 2.

| Model (OpenRouter id) | Weights, licence, size (R2, R6) | Hungarian, R5: rank, rank score, mode | Reading comprehension (MultiWikiQA-hu) | Hallucination rate (R5) | Pinned endpoint (R1) | Quantisation | Context | Input / output price | Document / personal cost per 1,000 | `temperature`, `seed` | EU endpoint | Gates |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| `z-ai/glm-5.3-flash` | Open, MIT, 321 B total (MoE) | 1, 1.37, few-shot; zero-shot 5, 1.61 | 69.4 few-shot, 63.9 zero-shot | 0.99 % | `inceptron/fp8` (alternative `near-ai/fp8`, 0.08 / 0.50) | fp8 | 1,048,576 | 0.10 / 0.50 | 0.63 / 1.15 | yes, yes | none for this model | all pass |
| `google/gemini-3.7-flash` | Closed | 1, 1.33, zero-shot | 62.5 | not reported | `google-vertex/global` | not stated | 1,048,576 | 0.75 / 3.75 | 4.69 / 8.63 | no, yes | none | fails G5 |
| `google/gemma-4-31b-it` | Open, Apache 2.0, 31 B dense | 5, 1.56, few-shot | 66.6 | not reported | `parasail/fp8` | fp8 | 262,144 | 0.15 / 0.40 | 0.82 / 1.59 | yes, yes | none | all pass |
| `qwen/qwen3.8-27b` | Open, Apache 2.0, 28 B dense | 5, 1.58, few-shot | 64.5 | not reported | `deepinfra/bf16` | bf16 | 262,144 | 0.15 / 1.875 | 1.33 / 2.18 | yes, yes | none | all pass |
| `qwen/qwen3.6-27b` | Open, Apache 2.0, 28 B dense | 5, 1.58, few-shot | 65.5 | not reported | `deepinfra/fp8` | fp8 | 262,144 | 0.32 / 3.20 | 2.56 / 4.32 | yes, yes | none | all pass |
| `openai/gpt-5.4-mini` | Closed | 5, 1.59, zero-shot (medium reasoning) | 62.7 | not reported | `azure` | not stated | 400,000 | 0.75 / 4.50 | 4.95 / 8.93 | no, yes | none | fails G5 |
| `google/gemini-3.1-flash-lite` | Closed | 7, 1.69, zero-shot (preview version) | 62.8 | not reported | `google-vertex/eu` | not stated | 1,048,576 | 0.275 / 1.65 | 1.82 / 3.27 | yes, yes | yes | fails G3 |
| `google/gemini-3.5-flash-lite` | Closed | 9, 1.85, zero-shot | 67.9 | 1.55 % | `google-vertex/eu` | not stated | 1,048,576 | 0.33 / 2.75 | 2.45 / 4.24 | no, yes | yes | fails G3, G5 |
| `openai/gpt-6-luna` | Closed | 10, 1.87, zero-shot | 61.4 | 1.43 % | `azure/eu` | not stated | 1,050,000 | 0.11 / 0.55 | 0.69 / 1.27 | no, yes | yes | fails G3, G5 |
| `mistralai/mistral-small-3.2-24b-instruct` | Open, Apache 2.0, 24 B | 10, 1.87, few-shot | 70.0 | not reported | `mistral/eu` | not stated | 32,768 | 0.10 / 0.30 | 0.56 / 1.07 | yes, yes | yes | fails G3 |

Read again on Thu 22 Oct 2026, 12:27 (R1, R2 and the public endpoint listing of the model, `GET /api/v1/models/z-ai/glm-5.3-flash/endpoints`, no key), as the checkpoint requires:

- GLM-5.3-Flash: R1 lists 30 zero-data-retention endpoints (32 on the evening of Wed 21 Oct), `inceptron/fp8` and `near-ai/fp8` among them, both fp8, both accepting `temperature`, `seed` and `tools`, both at 100 per cent uptime over the last 30 minutes (99.9 and 93.1 per cent over the last day). Inceptron's price rose from USD 0.10 / 0.50 to 0.175 / 0.69, which puts it above every other fp8 endpoint of the model on R1 (USD 1.03 / 1.94 per 1,000 answers on the two shapes of section 2); Near AI stays at 0.08 / 0.50 (0.54 / 0.96). Among the fp8 endpoints that accept `seed`, `novita/fp8` at 0.084 / 0.28 and `morph/fp8` at 0.16 / 0.65 are on R1 as well. The public endpoint listing names 34 endpoints, and Inceptron is among them again (it was absent on the evening of Wed 21 Oct).
- The other candidates: `parasail/fp8` for Gemma 4 31B at 0.15 / 0.40, `deepinfra/bf16` for Qwen3.8-27B at 0.15 / 1.875 and `deepinfra/fp8` for Qwen3.6-27B at 0.32 / 3.20, unchanged; the four Vertex endpoints of Gemini 3.7 Flash and the two Azure endpoints of GPT-5.4-mini still accept no `temperature` on R1, so G5 still fails for them; `google-vertex/eu` for Gemini 3.1 Flash-Lite is unchanged at 0.275 / 1.65. R2 lists every candidate.
- What follows for the choice: the gates and the ranking of section 4 stand. Within the pair of Wed 21 Oct, the cheaper endpoint by the rule of section 2 is now Near AI, and on Thu 22 Oct the student put it first (`checkpoint-2026-10-22.md`, item 3).

Considered and left out:

- `deepseek/deepseek-v4.1-flash` (open, MIT): R5 lists a "deepseek/deepseek-flash" of 10 Sept 2026 at rank 4, evaluated through DeepSeek's own API, with a parameter count (552 B) that does not match the 763 B of DeepSeek-V4.1-Flash in R6. The Hungarian result cannot be tied to the model OpenRouter serves, so G3 is not shown to pass.
- `openai/gpt-oss-120b` (open): rank 11 in R5, with a hallucination rate of 8.89 per cent, the highest of the models looked at.
- `anthropic/claude-haiku-4.5`: rank 12 in R5 and USD 1.10 / 5.50 at its EU endpoints. The newer Anthropic, Mistral (Small 4, Medium 3.5, Large 4), Kimi and MiniMax models on R1 have no Hungarian entry in R5.

Observations that bear on the choice:

- Every candidate that passes the gates is a model with open weights, and none of them has an EU endpoint with zero data retention on R1. The best EU option, Gemini 3.1 Flash-Lite on `google-vertex/eu` (the region the OCR model already uses), ranks 7 on R5 and would pass if G3 admitted rank 7.
- GLM-5.3-Flash is the strongest open-weight model on R5 by a clear margin (rank 1 against rank 5 for the next ones), with the lowest hallucination rate reported among the candidates of the table. Its open weights do not make local serving realistic on the project's hardware: at 321 B parameters it needs a multi-GPU server, while Gemma 4 31B and the two Qwen models fit one large GPU when quantised. The RTX 4060 Laptop GPU with 8 GB fits none of them.
- GLM-5.3-Flash, Gemini 3.7 Flash and both Qwen models are listed by R5 as reasoning models; Gemma 4 31B is an instruction-tuned model without a reasoning phase, which suggests a shorter time to first token. Only week 11 measures it.
- GLM-5.3-Flash is served by about thirty ZDR endpoints, many of them in fp4. The pinned endpoint is fp8, and the configuration adds `quantizations: ["fp8"]` beside the pin, so a re-listing of the provider in fp4 fails visibly instead of changing the model silently.
- R1 does not show the `data_collection` flag of each endpoint. A ZDR endpoint stores no prompt, so the two preferences are expected to agree, and the first request under the routing policy (HTTP 200, or an error when no endpoint qualifies) confirms it in week 11, as the model check of 2 Oct did for the embeddings.

## 4. Decision rule applied

Gates: four candidates pass (GLM-5.3-Flash, Gemma 4 31B, Qwen3.8-27B, Qwen3.6-27B). Gemini 3.7 Flash and GPT-5.4-mini fail G5 only: their endpoints do not accept `temperature`. The EU options fail G3.

Ranking, as the week 8 ranking that week 11 falls back on:

1. `z-ai/glm-5.3-flash`, pinned to `inceptron/fp8` (alternative `near-ai/fp8`): R5 rank 1.
2. `google/gemma-4-31b-it`, pinned to `parasail/fp8`: R5 rank 5, open, lowest cost of the rank-5 group.
3. `qwen/qwen3.8-27b`, pinned to `deepinfra/bf16`: R5 rank 5, open.
4. `qwen/qwen3.6-27b`, pinned to `deepinfra/fp8`: R5 rank 5, open, higher cost than 3.

If G5 is dropped, Gemini 3.7 Flash enters at place 2 (R5 rank 1, behind GLM-5.3-Flash on openness and cost) and GPT-5.4-mini at place 6.

Recommendation for Thu 22 Oct: choose GLM-5.3-Flash, pinned to the fp8 endpoint of Inceptron with fallbacks off, the routing policy, temperature 0, a fixed seed and reasoning off or at its lowest effort. The main reason: it passes every gate and is the best open-weight model on the only published Hungarian leaderboard, at rank 1 against rank 5 for the next candidates, with the lowest hallucination rate reported among the candidates and a cost of about USD 0.6 per thousand document answers. If it misses the bar of week 11, or its time to first token on the personal branch proves too long, Gemma 4 31B is checked next.

Points for the student to settle with the choice:

- The pinned provider. Inceptron and Near AI are smaller providers than DeepInfra, Parasail and Fireworks, which the project already uses; their ZDR status comes from R1 and is not verified. Fireworks serves GLM-5.3-Flash under ZDR as well, at USD 0.15 / 0.50, but its endpoint does not accept `seed`.
- The thresholds of the gates G3 (rank 5) and G5 (temperature and seed) are choices made in this table, not stated in the design, and decide whether Gemini 3.7 Flash and the EU options compete.
- Whether a lower Hungarian rank is accepted for processing inside the EU (Gemini 3.1 Flash-Lite on `google-vertex/eu`), which the design leaves to future work.
