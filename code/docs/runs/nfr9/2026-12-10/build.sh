#!/bin/sh
# Builds the three records chunk configurations under Qwen3-Embedding-4B inside the worker container, one after the other
for c in semantic-512-records structure-512-64-records fixed-256-64-records; do
  echo "== $c start $(date -u +%H:%M:%S)"
  docker exec rag-worker node apps/worker/src/cli.ts build --chunk "$c" --embedding qwen3_4b
  echo "== $c end $(date -u +%H:%M:%S) exit $?"
done
echo finished > /tmp/rag-build-done
