#!/bin/sh
# Backup and restore check of the storage acceptance test (docs/storage-test.md, criterion K1).
# Run on the server by packages/eval/src/storage/backup.ts over SSH (sh -s -- <embedding configuration>).
# It dumps the database in the custom format, as the nightly backup could, restores the dump into a
# scratch database in the same container, compares the chunk and vector rows of the two databases,
# checks that the HNSW index came back, drops the scratch database and removes the dump. It touches
# no other container. The last line of its output is a JSON record.
set -eu

TABLE="chunk_embedding_${1:?embedding configuration}"
C=rag-db
SCRATCH=rag_restore_check
DUMP=/tmp/restore-check.dump

now() { date +%s.%N; }
elapsed() { awk -v a="$1" -v b="$2" 'BEGIN { printf "%.3f", b - a }'; }
sql() { docker exec "$C" psql -U rag -d "$1" -At -c "$2"; }

VECTORS="select count(*)::text || ' ' || md5(coalesce(string_agg(chunk_id::text || ':' || embedding::text, ';' order by chunk_id), '')) from $TABLE"
CHUNKS='select count(*) from "Chunk"'
INDEX="select count(*) from pg_indexes where indexname = '${TABLE}_embedding_hnsw'"

t0=$(now)
docker exec "$C" pg_dump -U rag -d rag -Fc -f "$DUMP"
t1=$(now)
bytes=$(docker exec "$C" stat -c %s "$DUMP")
docker exec "$C" dropdb -U rag --if-exists "$SCRATCH"
docker exec "$C" createdb -U rag "$SCRATCH"
docker exec "$C" pg_restore -U rag -d "$SCRATCH" --no-owner "$DUMP"
t2=$(now)

set -- $(sql rag "$VECTORS")
rows=$1; sum=$2
set -- $(sql "$SCRATCH" "$VECTORS")
rrows=$1; rsum=$2
chunks=$(sql rag "$CHUNKS")
rchunks=$(sql "$SCRATCH" "$CHUNKS")
index=$(sql "$SCRATCH" "$INDEX")

docker exec "$C" dropdb -U rag "$SCRATCH"
docker exec "$C" rm -f "$DUMP"

mem=$(docker exec "$C" cat /sys/fs/cgroup/memory.current)
peak=$(docker exec "$C" cat /sys/fs/cgroup/memory.peak 2>/dev/null || echo 0)
limit=$(docker exec "$C" cat /sys/fs/cgroup/memory.max)
[ "$sum" = "$rsum" ] && equal=true || equal=false
[ "$index" = "1" ] && restored=true || restored=false

printf '{"dumpSeconds":%s,"restoreSeconds":%s,"dumpBytes":%s,"vectorRows":%s,"restoredVectorRows":%s,"vectorChecksumEqual":%s,"chunkRows":%s,"restoredChunkRows":%s,"hnswIndexRestored":%s,"memoryBytes":%s,"memoryPeakBytes":%s,"memoryLimitBytes":%s}\n' \
  "$(elapsed "$t0" "$t1")" "$(elapsed "$t1" "$t2")" "$bytes" "$rows" "$rrows" "$equal" "$chunks" "$rchunks" "$restored" "$mem" "$peak" "$limit"
