"""Figures of the NFR9 sampling window from the three sample files and the request log.

usage: python analyse.py <folder with stats.csv, host.csv, pg.csv, requests.csv> [restart-from restart-to]

stats.csv  time,container,CPU %,memory used / limit   (docker stats --no-stream, one round about every 2 s)
host.csv   time,load 1 min,load 5 min,load 15 min,memory used MiB,memory available MiB,swap used MiB
pg.csv     time,application,client address,state,connections   (pg_stat_activity of the database "rag")
requests.csv   start,status,ms,cache,sufficient,score,allowance,question

CPU is reported in vCPUs (docker's percentage divided by 100: 100 % is one core).
"""
import csv
import statistics
import sys
from collections import defaultdict
from pathlib import Path

folder = Path(sys.argv[1])
restart = (sys.argv[2], sys.argv[3]) if len(sys.argv) > 3 else None
NAMES = ['rag-db', 'rag-web', 'rag-worker']
LIMITS = {'rag-db': (2.0, 4096), 'rag-web': (1.5, 2048), 'rag-worker': (1.0, 2048)}


def mib(text):
    value = text.split('/')[0].strip()
    for unit, factor in (('GiB', 1024), ('MiB', 1), ('KiB', 1 / 1024), ('B', 1 / 1048576)):
        if value.endswith(unit):
            return float(value[: -len(unit)]) * factor
    raise ValueError(text)


rounds = defaultdict(dict)
for time, name, cpu, memory in csv.reader((folder / 'stats.csv').open(encoding='utf-8')):
    rounds[time][name] = (float(cpu.rstrip('%')) / 100, mib(memory))
times = sorted(rounds)


def p95(values):
    ordered = sorted(values)
    return ordered[min(len(ordered) - 1, int(round(0.95 * (len(ordered) - 1))))]


def table(label, chosen):
    print(f'\n{label}: {len(chosen)} rounds, {chosen[0]} to {chosen[-1]}')
    print('container    limit CPU  median CPU  p95 CPU  peak CPU  limit MiB  median MiB  peak MiB')
    complete = [t for t in chosen if all(n in rounds[t] for n in NAMES)]
    for name in NAMES:
        cpu = [rounds[t][name][0] for t in chosen if name in rounds[t]]
        mem = [rounds[t][name][1] for t in chosen if name in rounds[t]]
        print(f'{name:<12} {LIMITS[name][0]:>9.2f} {statistics.median(cpu):>11.3f} {p95(cpu):>8.3f} {max(cpu):>9.3f} {LIMITS[name][1]:>10} {statistics.median(mem):>11.1f} {max(mem):>9.1f}')
    cpu = [sum(rounds[t][n][0] for n in NAMES) for t in complete]
    mem = [sum(rounds[t][n][1] for n in NAMES) for t in complete]
    peak = max(complete, key=lambda t: sum(rounds[t][n][0] for n in NAMES))
    print(f'{"together":<12} {4.5:>9.2f} {statistics.median(cpu):>11.3f} {p95(cpu):>8.3f} {max(cpu):>9.3f} {8192:>10} {statistics.median(mem):>11.1f} {max(mem):>9.1f}')
    print(f'peak of the sum at {peak}: ' + ', '.join(f'{n} {rounds[peak][n][0]:.3f}' for n in NAMES))
    print(f'rounds with a container missing: {len(chosen) - len(complete)}')


gaps = [(a, b) for a, b in zip(times, times[1:]) if (int(b[11:13]) * 3600 + int(b[14:16]) * 60 + int(b[17:19])) - (int(a[11:13]) * 3600 + int(a[14:16]) * 60 + int(a[17:19])) > 4]
print(f'rounds: {len(times)}; gaps longer than 4 s between rounds: {gaps}')
table('whole window', times)
if restart:
    table(f'without {restart[0]} to {restart[1]} (restart of web and worker)', [t for t in times if not restart[0] <= t <= restart[1]])
    table('before the restart', [t for t in times if t < restart[0]])
    table('after the restart', [t for t in times if t > restart[1]])
    print('\nrounds of the restart interval:')
    for t in times:
        if restart[0] <= t <= restart[1]:
            print(' ', t, ' '.join(f'{n} {rounds[t][n][0]:.3f} {rounds[t][n][1]:.0f}MiB' if n in rounds[t] else f'{n} missing' for n in NAMES))

print('\nhost (every tenth round):')
host = list(csv.reader((folder / 'host.csv').open(encoding='utf-8')))
for index, label in ((1, 'load average 1 min'), (4, 'memory used MiB'), (5, 'memory available MiB'), (6, 'swap used MiB')):
    values = [float(row[index]) for row in host]
    print(f'  {label}: min {min(values):g}, median {statistics.median(values):g}, max {max(values):g}')

print('\ndatabase connections by client address and state (rounds seen, most at once):')
seen = defaultdict(list)
for time, application, client, state, count in csv.reader((folder / 'pg.csv').open(encoding='utf-8')):
    seen[(client, state)].append(int(count))
for (client, state), counts in sorted(seen.items()):
    print(f'  {client:<12} {state:<22} {len(counts):>3} rounds, at most {max(counts)}')

rows = list(csv.DictReader((folder / 'requests.csv').open(encoding='utf-8')))
inside = [row for row in rows if times[0] <= row['startUtc'] <= times[-1]]
ms = [int(row['ms']) for row in inside]
status = defaultdict(int)
for row in inside:
    status[row['status']] += 1
seconds = (int(inside[-1]['startUtc'][11:13]) * 3600 + int(inside[-1]['startUtc'][14:16]) * 60 + int(inside[-1]['startUtc'][17:19])) - (int(inside[0]['startUtc'][11:13]) * 3600 + int(inside[0]['startUtc'][14:16]) * 60 + int(inside[0]['startUtc'][17:19]))
print(f'\nrequests: {len(rows)} sent, {len(inside)} inside the window, first {inside[0]["startUtc"]}, last {inside[-1]["startUtc"]}')
print(f'  status codes: {dict(status)}; one request every {seconds / (len(inside) - 1):.1f} s')
print(f'  response time ms: median {statistics.median(ms):.0f}, p95 {p95(ms)}, max {max(ms)}')
print(f'  cache: {dict((value, sum(1 for row in inside if row["cache"] == value)) for value in sorted(set(row["cache"] for row in inside)))}')
print(f'  evidence sufficient: {sum(1 for row in inside if row["sufficient"] == "True")} of {sum(1 for row in inside if row["status"] == "200")}')
print(f'  distinct questions: {len(set(row["question"] for row in rows))}')
