#!/bin/sh
# Builds and replaces the web and worker containers on the server (deploy/README.md), run by tools/deploy-web.ps1
# after it has copied src.tar.gz, or by hand in /opt/rag-assistant. It unpacks the sources into src/,
# builds the two images, applies the pending database migrations in a one-off container of the new
# worker image (prisma migrate deploy; a failed migration stops the deploy before any container is
# replaced), recreates the web and worker services only (--no-deps: the database is not
# touched), waits for the web health check and asks /api/health on the loopback port.
set -eu
cd /opt/rag-assistant
# scp does not keep the mode; cron runs backup.sh directly
chmod 755 backup.sh update-web.sh
if [ -f src.tar.gz ]; then
  rm -rf src.new
  mkdir src.new
  tar -xzf src.tar.gz -C src.new
  rm -rf src
  mv src.new src
  rm src.tar.gz
fi
grep -q '^JWT_SECRET=' .env || { echo 'JWT_SECRET is missing from /opt/rag-assistant/.env (deploy/README.md)' >&2; exit 1; }
docker compose build web worker
# The database is running and is never recreated here; the migrations of the new image are applied first
docker compose run --rm --no-deps -w /app/packages/db worker ./node_modules/.bin/prisma migrate deploy || { echo 'the database migration failed: no container was replaced' >&2; exit 1; }
docker compose up -d --no-deps web worker
status=starting
for i in $(seq 1 45); do
  status=$(docker inspect -f '{{.State.Health.Status}}' rag-web)
  [ "$status" = healthy ] && break
  sleep 2
done
docker compose ps
echo "rag-web: $status"
echo "rag-worker: $(docker inspect -f '{{.State.Status}}' rag-worker)"
curl -fsS http://127.0.0.1:3100/api/health
echo
