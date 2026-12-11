#!/bin/sh
# Nightly backup (deploy/README.md), run by root's cron at 03:15:
#   15 3 * * * /opt/rag-assistant/backup.sh
# One compressed plain dump of the database per day in backups/, written under a temporary name and
# renamed only when pg_dump succeeds, so a failed night never leaves a truncated file, and one archive
# of the data volume (the original files, the block files and the BM25 index files, architecture
# note Section 11), made the same way by a throwaway container that mounts the volume read-only.
# Dumps and archives older than seven days are removed.
set -eu
cd /opt/rag-assistant
day=$(date +%F)
docker exec rag-db pg_dump -U rag --compress=gzip:6 rag > "backups/rag-$day.sql.gz.part"
mv "backups/rag-$day.sql.gz.part" "backups/rag-$day.sql.gz"
docker run --rm -v rag-assistant_files:/data/files:ro -v /opt/rag-assistant/backups:/backups alpine:3.20 \
  sh -c "tar -czf /backups/files-$day.tar.gz.part -C /data/files . && mv /backups/files-$day.tar.gz.part /backups/files-$day.tar.gz"
find backups -name 'rag-*.sql.gz' -mtime +7 -delete
find backups -name 'files-*.tar.gz' -mtime +7 -delete
