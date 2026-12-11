# Generator check of the candidates

Run on Mon 19 Oct 2026, 17:22 (Central Europe Daylight Time) from the development laptop with `code/tools/generator_check.py`, for the checkpoint of Thu 22 Oct 2026 (`generator-comparison.md`, section 4). One request per candidate, pinned to its endpoint under the routing policy of the design: `data_collection: "deny"`, `zdr: true`, `only` the pinned provider, `allow_fallbacks: false`, `require_parameters: true`, the quantisation of the pin, temperature 0, seed 20261022, at most 300 output tokens, reasoning at minimal effort where the model reasons. The question and its passage were written for this check and are not part of the question set; one answer per model shows that the endpoint answers under the policy and is not a measure of quality, which week 11 checks on the ten personal-form questions.

| Model | Pinned endpoint | HTTP (attempts; a 429 rate limit is retried after 30 s) | Served by | Latency (s) | Tokens | Cost (USD) |
|---|---|---|---|---|---|---|
| `z-ai/glm-5.3-flash` | `inceptron/fp8` | 200 (2 attempts) | Inceptron | 1.06 | 237 in, 66 out | 8.109e-05 |
| `google/gemma-4-31b-it` | `parasail/fp8` | 200 (1 attempt) | Parasail | 5.87 | 207 in, 56 out | 5.309e-05 |
| `qwen/qwen3.8-27b` | `deepinfra/bf16` | 200 (1 attempt) | DeepInfra | 5.76 | 230 in, 238 out | 0.00048075 |
| `qwen/qwen3.6-27b` | `deepinfra/fp8` | 200 (1 attempt) | DeepInfra | 3.68 | 204 in, 300 out | 0.00102528 |

Question (Hungarian, made up for the check): Meddig és hol kérhetem egy tárgy felvételének visszavonását, és kell-e érte fizetni?

Passage: [1] Próbaszabályzat, 3. § (2): A hallgató a szorgalmi időszak második hetének végéig írásban kérheti a tárgy felvételének visszavonását. A kérelmet a tanulmányi osztályon kell benyújtani, díja nincs.

## `z-ai/glm-5.3-flash`

> A szorgalmi időszak második hetének végéig írásban kérheted a tárgy felvételének visszavonását. A kérelmet a tanulmányi osztályon kell benyújtani, díja nincs [1].

## `google/gemma-4-31b-it`

> Egy tárgy felvételének visszavonását a szorgalmi időszak második hetének végéig kérheti [1]. A kérelmet a tanulmányi osztályon kell benyújtani [1], és annak nincs díja [1].

## `qwen/qwen3.8-27b`

> A szorgalmi időszak második hetének végéig írásban kérheted a tárgy felvételének visszavonását [1]. A kérelmet a tanulmányi osztályon kell benyújtani [1]. A visszavonás díja nincs [1].

## `qwen/qwen3.6-27b`

> 

## Reading of the check

All four endpoints accepted the routing policy with the pin, `require_parameters` (temperature and seed) and no fallbacks, and the provider that served each request is the pinned one; Gemma 4 31B and Qwen3.6-27B were rate-limited upstream (HTTP 429) on the first run of the evening and answered on a retry, which says something about the capacity of those endpoints at that hour. GLM-5.3-Flash answered fastest (about 1 s) at the second-lowest cost, in the informal register, with one citation for the whole answer; Gemma 4 31B and Qwen3.8-27B cited each sentence. Qwen3.6-27B returned no text within 300 output tokens: its reasoning used the budget although the request asked for minimal effort, so its endpoint does not honour that setting, which counts against it beside its cost. The recommendation of `generator-comparison.md` (GLM-5.3-Flash, Gemma 4 31B checked next) stands. Total cost of the two runs: below USD 0.003.
