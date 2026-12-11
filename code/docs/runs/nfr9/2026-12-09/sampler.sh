#!/bin/sh
# sampler.sh <seconds>: samples the three containers of the Compose project rag-assistant about every
# 2 s (docker stats --no-stream), and every tenth sample the host load, the host memory and the
# connections to the project's database. Read only. Writes under /tmp only.
END=$(( $(date +%s) + ${1:-780} ))
OUT=/tmp/rag-nfr9-stats.csv
PG=/tmp/rag-nfr9-pg.csv
HOSTF=/tmp/rag-nfr9-host.csv
: > "$OUT"; : > "$PG"; : > "$HOSTF"
n=0
while [ "$(date +%s)" -lt "$END" ]; do
  t=$(date -u +%Y-%m-%dT%H:%M:%SZ)
  docker stats --no-stream --format "$t,{{.Name}},{{.CPUPerc}},{{.MemUsage}}" rag-db rag-web rag-worker >> "$OUT"
  if [ $((n % 10)) -eq 0 ]; then
    echo "$t,$(cut -d' ' -f1-3 /proc/loadavg | tr ' ' ','),$(free -m | awk 'NR==2{printf "%s,%s,", $3, $7} NR==3{print $3}')" >> "$HOSTF"
    docker exec rag-db psql -U rag -d rag -At -F, -c "select '$t', coalesce(nullif(application_name,''),'-'), coalesce(host(client_addr),'local'), coalesce(state,'-'), count(*) from pg_stat_activity where datname='rag' and pid<>pg_backend_pid() group by 2,3,4 order by 2,3,4" >> "$PG" 2>/dev/null
  fi
  n=$((n+1))
done
echo done > /tmp/rag-nfr9-done
