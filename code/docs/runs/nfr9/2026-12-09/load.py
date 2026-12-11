# load.py <out.csv> <requests> <interval seconds>: a steady stream of distinct questions to the public
# context endpoint of the deployed assistant (read only; one query embedding and one reranking call
# each). Writes one row per request: start time (UTC), status, milliseconds, cache field, evidence, score.
import csv
import datetime
import json
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

BASE = "https://uni-context-agent.iditechs.com/api/v1/context?"
SUBJECTS = [
    "Matematikai alapismeretek", "Az informatika matematikai alapjai", "Elektronikai alapismeretek", "Analízis I.",
    "Diszkrét matematika és lineáris algebra", "Analízis II.", "Fizika", "Valószínűségszámítás és matematikai statisztika",
    "Tanulásmódszertan", "Vállalkozásszervezés és projektmenedzsment", "Tutorálás", "Problémamegoldás programozással",
    "Szoftverfejlesztés alapjai", "Adatbázisok", "Elektronika", "Haladó szoftverfejlesztés", "Digitális rendszerek",
    "Számítógép hálózatok", "Full-stack szoftverfejlesztés", "Szoftvertechnológia", "Mesterséges intelligencia",
    "Operációs rendszerek", "Számítógép architektúrák alapjai", "Szakmai szigorlat",
]
TEMPLATES = [
    "Hány kreditet ér a(z) {s} tárgy?",
    "How many credits is {s} worth?",
    "Melyik félévben szerepel a mintatantervben a(z) {s}?",
    "What is the prerequisite of {s}?",
    "Ki a tantárgyfelelőse a(z) {s} tárgynak?",
    "How is {s} assessed?",
    "Hány óra előadása van hetente a(z) {s} tárgynak?",
]
GENERAL = [
    "Mikor van rektori szünet 2026 novemberében?", "When does the exam period start in the autumn semester?",
    "Mekkora plágiumellenőrzési eredményt fogadhat el a belső konzulens?", "How much is the fee for submitting a thesis late?",
    "Hogyan kell jelentkezni szakmai gyakorlatra?", "How many consultations must the consultation log of a thesis hold?",
    "Mi a szakdolgozat leadási határideje?", "What is the maximum length of a BSc thesis?",
    "Hány kredit szükséges az oklevélhez a mérnökinformatikus alapszakon?", "Who signs the thesis worksheet?",
    "Mikor kezdődik a szorgalmi időszak a tavaszi félévben?", "What happens if I fail an exam three times?",
    "Hogyan lehet tantárgyat elismertetni?", "What is the deadline for subject registration?",
    "Mennyi a késedelmes tárgyfelvétel díja?", "How do I request a student status certificate?",
]


def questions(count):
    pool = list(GENERAL)
    for template in TEMPLATES:
        for subject in SUBJECTS:
            pool.append(template.format(s=subject))
    # Interleave the kinds so that the stream is mixed from the start
    mixed = []
    step = 7
    index = 0
    seen = set()
    while len(mixed) < min(count, len(pool)):
        if index not in seen:
            seen.add(index)
            mixed.append(pool[index])
        index = (index + step) % len(pool)
        if len(seen) == len(pool):
            break
    return mixed[:count]


def main():
    out, count, interval = sys.argv[1], int(sys.argv[2]), float(sys.argv[3])
    with open(out, "w", newline="", encoding="utf-8") as handle:
        writer = csv.writer(handle)
        writer.writerow(["startUtc", "status", "ms", "cache", "sufficient", "score", "remainingMinute", "question"])
        for question in questions(count):
            begun = time.time()
            stamp = datetime.datetime.fromtimestamp(begun, datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
            status, cache, sufficient, score, remaining = 0, "", "", "", ""
            try:
                with urllib.request.urlopen(BASE + urllib.parse.urlencode({"q": question}), timeout=90) as response:
                    status = response.status
                    cache = response.headers.get("X-Cache", "")
                    remaining = response.headers.get("RateLimit", "")
                    body = json.load(response)
                    sufficient = body["evidence"]["sufficient"]
                    score = body["evidence"]["score"]
            except urllib.error.HTTPError as error:
                status = error.code
                remaining = error.headers.get("Retry-After", "")
            except Exception as error:  # a timeout or a network error is recorded and the stream goes on
                status = -1
                cache = type(error).__name__
            ms = round((time.time() - begun) * 1000)
            writer.writerow([stamp, status, ms, cache, sufficient, score, remaining, question])
            handle.flush()
            wait = interval - (time.time() - begun)
            if status == 429:
                wait = max(wait, 20)
            if wait > 0:
                time.sleep(wait)


main()
