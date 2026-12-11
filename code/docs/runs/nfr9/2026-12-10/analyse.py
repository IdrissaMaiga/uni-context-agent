"""Figures of the NFR9 window of 10 December 2026: the three containers under chat answers and index builds.

usage: python analyse.py <folder with stats.csv and host.csv>

The phases come from build.log (the build of each records configuration inside the worker container)
and chat.csv (the twelve chat questions asked in the signed-in browser tab). CPU in vCPUs (docker's
percentage divided by 100), memory in MiB as docker stats reports it.
"""
import csv
import statistics
import sys
from collections import defaultdict
from pathlib import Path

folder = Path(sys.argv[1])
NAMES = ['rag-db', 'rag-web', 'rag-worker']
LIMITS = {'rag-db': (2.0, 4096), 'rag-web': (1.5, 2048), 'rag-worker': (1.0, 2048)}
PHASES = [
    ('idle before the builds', '2026-12-10T14:30:54Z', '2026-12-10T14:31:13Z'),
    ('chat answers during the chunk stage of semantic-512-records', '2026-12-10T14:31:14Z', '2026-12-10T14:34:45Z'),
    ('chunk stage of semantic-512-records alone', '2026-12-10T14:34:46Z', '2026-12-10T14:46:39Z'),
    ('embedding, index and switch of semantic-512-records', '2026-12-10T14:46:40Z', '2026-12-10T14:50:43Z'),
    ('builds of structure-512-64-records and fixed-256-64-records', '2026-12-10T14:50:44Z', '2026-12-10T14:54:39Z'),
    ('idle after the builds', '2026-12-10T14:54:40Z', '2026-12-10T14:59:59Z'),
]


def mib(text):
    value = text.split('/')[0].strip()
    for unit, factor in (('GiB', 1024), ('MiB', 1), ('KiB', 1 / 1024), ('B', 1 / 1048576)):
        if value.endswith(unit):
            return float(value[: -len(unit)]) * factor
    raise ValueError(text)


def p95(values):
    ordered = sorted(values)
    return ordered[min(len(ordered) - 1, int(round(0.95 * (len(ordered) - 1))))]


rounds = defaultdict(dict)
for time, name, cpu, memory in csv.reader((folder / 'stats.csv').open(encoding='utf-8')):
    rounds[time][name] = (float(cpu.rstrip('%')) / 100, mib(memory))
times = sorted(rounds)
seconds = lambda t: int(t[11:13]) * 3600 + int(t[14:16]) * 60 + int(t[17:19])
gaps = [(a, b) for a, b in zip(times, times[1:]) if seconds(b) - seconds(a) > 4]
print(f'rounds: {len(times)}, {times[0]} to {times[-1]}; gaps longer than 4 s: {gaps}')


def table(label, chosen):
    complete = [t for t in chosen if all(n in rounds[t] for n in NAMES)]
    print(f'\n{label}: {len(chosen)} rounds ({len(chosen) - len(complete)} with a container missing)')
    print('container    limit CPU  median CPU  p95 CPU  peak CPU  limit MiB  median MiB  peak MiB')
    for name in NAMES:
        cpu = [rounds[t][name][0] for t in chosen if name in rounds[t]]
        mem = [rounds[t][name][1] for t in chosen if name in rounds[t]]
        print(f'{name:<12} {LIMITS[name][0]:>9.2f} {statistics.median(cpu):>11.3f} {p95(cpu):>8.3f} {max(cpu):>9.3f} {LIMITS[name][1]:>10} {statistics.median(mem):>11.1f} {max(mem):>9.1f}')
    cpu = [sum(rounds[t][n][0] for n in NAMES) for t in complete]
    mem = [sum(rounds[t][n][1] for n in NAMES) for t in complete]
    peak = max(complete, key=lambda t: sum(rounds[t][n][0] for n in NAMES))
    print(f'{"together":<12} {4.5:>9.2f} {statistics.median(cpu):>11.3f} {p95(cpu):>8.3f} {max(cpu):>9.3f} {8192:>10} {statistics.median(mem):>11.1f} {max(mem):>9.1f}')
    print(f'peak of the sum at {peak}: ' + ', '.join(f'{n} {rounds[peak][n][0]:.3f}' for n in NAMES))


table('whole window', times)
for label, start, end in PHASES:
    chosen = [t for t in times if start <= t <= end]
    if chosen:
        table(label, chosen)

print('\nhost (every tenth round):')
host = list(csv.reader((folder / 'host.csv').open(encoding='utf-8')))
for index, label in ((1, 'load average 1 min'), (4, 'memory used MiB'), (5, 'memory available MiB'), (6, 'swap used MiB')):
    values = [float(row[index]) for row in host]
    print(f'  {label}: min {min(values):g}, median {statistics.median(values):g}, max {max(values):g}')

chat = list(csv.DictReader((folder / 'chat.csv').open(encoding='utf-8')))
spans = [seconds(row['answerStoredUtc']) - seconds(row['startUtc']) for row in chat]
print(f'\nchat: {len(chat)} questions, {chat[0]["startUtc"]} to {chat[-1]["answerStoredUtc"]}; '
      f'{sum(r["branch"] == "document" for r in chat)} document, {sum(r["branch"] == "personal" for r in chat)} personal; '
      f'question sent to answer stored, s: median {statistics.median(spans)}, max {max(spans)}')
