"""Generator check through OpenRouter before the checkpoint of Thu 22 Oct 2026 (architecture note,
Sections 7.1 and 7.7; docs/generator-comparison.md, section 4).

Sends one short grounded question, written for this check and not taken from the question set, to
each candidate that passed the gates of the comparison, pinned to its endpoint under the routing
policy of the design (data_collection deny, zdr true, the one provider, no fallbacks, temperature
0, a fixed seed, require_parameters). Records per candidate: HTTP status, the provider that served,
latency, tokens, cost from the generation record, and the answer, so that the choice of Thursday
rests on endpoints that answer under the policy. About USD 0.001 per candidate.

Usage (from the project root, with OPENROUTER_API_KEY in code/.env):
  python code/tools/generator_check.py
"""
import datetime as dt
import json
import pathlib
import sys
import time

import requests
from dotenv import dotenv_values

ROOT = pathlib.Path(__file__).resolve().parents[2]
OUT = ROOT / "code" / "docs" / "generator-check.md"
API = "https://openrouter.ai/api/v1"
SEED = 20261022

# The four candidates of section 4 of the comparison, with their pinned endpoints and quantisation
CANDIDATES = [
    {"model": "z-ai/glm-5.3-flash", "provider": "inceptron/fp8", "quantization": "fp8", "reasoning_off": True},
    {"model": "google/gemma-4-31b-it", "provider": "parasail/fp8", "quantization": "fp8", "reasoning_off": False},
    {"model": "qwen/qwen3.8-27b", "provider": "deepinfra/bf16", "quantization": "bf16", "reasoning_off": True},
    {"model": "qwen/qwen3.6-27b", "provider": "deepinfra/fp8", "quantization": "fp8", "reasoning_off": True},
]

# A made-up passage and question in the style of the corpus, written for this check only
SYSTEM = ("Egyetemi hallgatók kérdéseire válaszolsz, kizárólag a megadott forrásrészletek alapján. "
          "Minden állítás után jelöld a forrást szögletes zárójelben, például [1]. Ha a részletek nem "
          "tartalmazzák a választ, mondd ki, hogy nem található. A kérdés nyelvén válaszolj.")
CONTEXT = ("[1] Próbaszabályzat, 3. § (2): A hallgató a szorgalmi időszak második hetének végéig "
           "írásban kérheti a tárgy felvételének visszavonását. A kérelmet a tanulmányi osztályon kell "
           "benyújtani, díja nincs.")
QUESTION = "Meddig és hol kérhetem egy tárgy felvételének visszavonását, és kell-e érte fizetni?"


def generation_record(gen_id, key):
    for _ in range(6):
        time.sleep(1.5)
        r = requests.get(f"{API}/generation", params={"id": gen_id}, headers={"Authorization": f"Bearer {key}"}, timeout=30)
        if r.status_code == 200:
            return r.json().get("data") or {}
    return {}


def check(candidate, key):
    provider = {
        "data_collection": "deny",
        "zdr": True,
        "only": [candidate["provider"]],
        "allow_fallbacks": False,
        "require_parameters": True,
        "quantizations": [candidate["quantization"]],
    }
    body = {
        "model": candidate["model"],
        "messages": [{"role": "system", "content": SYSTEM}, {"role": "user", "content": f"Források:\n{CONTEXT}\n\nKérdés: {QUESTION}"}],
        "temperature": 0,
        "seed": SEED,
        "max_tokens": 300,
        "provider": provider,
    }
    if candidate["reasoning_off"]:
        body["reasoning"] = {"effort": "minimal", "exclude": True}
    # An upstream rate limit (HTTP 429) is not a refusal under the policy: wait and try again, three times
    for attempt in range(4):
        started = time.monotonic()
        r = requests.post(f"{API}/chat/completions", json=body, headers={"Authorization": f"Bearer {key}"}, timeout=120)
        seconds = time.monotonic() - started
        if r.status_code != 429 or attempt == 3:
            break
        time.sleep(30)
    row = {"model": candidate["model"], "pinned": candidate["provider"], "status": r.status_code, "seconds": round(seconds, 2), "attempts": attempt + 1}
    try:
        data = r.json()
    except ValueError:
        row["error"] = r.text[:300]
        return row
    if r.status_code != 200 or "choices" not in data:
        row["error"] = json.dumps(data.get("error", data))[:400]
        return row
    row["served_by"] = data.get("provider", "")
    row["answer"] = (data["choices"][0]["message"].get("content") or "").strip()
    usage = data.get("usage") or {}
    row["tokens"] = f"{usage.get('prompt_tokens')} in, {usage.get('completion_tokens')} out"
    gen = generation_record(data.get("id", ""), key) if data.get("id") else {}
    row["cost"] = gen.get("total_cost", usage.get("cost"))
    row["served_by"] = gen.get("provider_name") or row["served_by"]
    return row


def main():
    key = (dotenv_values(ROOT / "code" / ".env").get("OPENROUTER_API_KEY") or "").strip()
    if not key:
        sys.exit("OPENROUTER_API_KEY is not set in code/.env")
    rows = []
    for candidate in CANDIDATES:
        row = check(candidate, key)
        rows.append(row)
        print(f"{row['model']} ({row['pinned']}): HTTP {row['status']}, served by {row.get('served_by', '-')}, {row['seconds']} s, cost {row.get('cost')}" + (f", error {row['error'][:160]}" if "error" in row else ""))
    now = dt.datetime.now().astimezone()
    lines = [
        "# Generator check of the candidates",
        "",
        f"Run on {now:%a %d %b %Y, %H:%M} ({now.tzname()}) from the development laptop with `code/tools/generator_check.py`, for the checkpoint of Thu 22 Oct 2026 (`generator-comparison.md`, section 4). One request per candidate, pinned to its endpoint under the routing policy of the design: `data_collection: \"deny\"`, `zdr: true`, `only` the pinned provider, `allow_fallbacks: false`, `require_parameters: true`, the quantisation of the pin, temperature 0, seed {SEED}, at most 300 output tokens, reasoning at minimal effort where the model reasons. The question and its passage were written for this check and are not part of the question set; one answer per model shows that the endpoint answers under the policy and is not a measure of quality, which week 11 checks on the ten personal-form questions.",
        "",
        "| Model | Pinned endpoint | HTTP (attempts; a 429 rate limit is retried after 30 s) | Served by | Latency (s) | Tokens | Cost (USD) |",
        "|---|---|---|---|---|---|---|",
    ]
    for row in rows:
        lines.append(f"| `{row['model']}` | `{row['pinned']}` | {row['status']} ({row['attempts']} attempt{'s' if row['attempts'] > 1 else ''}) | {row.get('served_by', '')} | {row['seconds']} | {row.get('tokens', '')} | {row.get('cost', '')} |")
    lines += ["", "Question (Hungarian, made up for the check): " + QUESTION, "", "Passage: " + CONTEXT, ""]
    for row in rows:
        lines.append(f"## `{row['model']}`")
        lines.append("")
        if "error" in row:
            lines.append(f"Refused under the policy: `{row['error']}`")
        else:
            lines.append("> " + row["answer"].replace("\n", "\n> "))
        lines.append("")
    OUT.write_text("\n".join(lines), encoding="utf-8")
    print(f"written {OUT}")


if __name__ == "__main__":
    main()
