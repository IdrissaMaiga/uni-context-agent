# Production image of the ingestion worker (architecture.md, Sections 3.3 and 11; deploy/README.md).
# Built on the server from the workspace root (code/) as the build context, like the web image:
#   docker compose build worker     (in /opt/rag-assistant, context ./src)
# The same base image as apps/web/Dockerfile; the workspace is installed from the lock file and the
# TypeScript sources run directly through Node's type stripping, so there is no build step. The
# worker runs as the unprivileged node user with the data volume at /data/files. No secret is
# needed at build time: the configuration is read from the environment at start. The image also
# runs the database migrations of a deploy (`prisma migrate deploy` in a one-off container,
# deploy/update-web.sh), so the install keeps the Prisma CLI, a development dependency of
# packages/db: NODE_ENV=production is set only after it. The tokeniser and the vector cache live on
# the data volume (TOKENISER_CACHE_DIR, VECTOR_CACHE_DIR), so a redeploy fetches and embeds nothing again.

ARG NODE_IMAGE=node:24.21.0-bookworm-slim

FROM ${NODE_IMAGE}
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    FILES_DIR=/data/files \
    TOKENISER_CACHE_DIR=/data/files/.cache/tokenisers \
    VECTOR_CACHE_DIR=/data/files/.cache/embeddings
# OpenSSL for the Prisma schema engine of the migration step
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
RUN npm install --global pnpm@12.10.1 --no-fund --no-audit
WORKDIR /app
# Dependencies first, from the lock file alone, so a change of the sources reuses this layer
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
RUN pnpm fetch
COPY . .
# The install also generates the Prisma client (postinstall of packages/db). NODE_ENV is not
# production yet, so the development dependencies are installed too, and the build stops here if
# the Prisma CLI that the migration step needs is missing
RUN pnpm install --offline --frozen-lockfile && pnpm --filter @rag/db exec prisma --version
ENV NODE_ENV=production
# The data volume (original documents, BM25 index files and the caches); a new named volume takes this owner
RUN mkdir -p /data/files/.cache && chown -R node:node /data/files
USER node
# An existing named volume keeps its own contents, so the cache directory is made at start as well
CMD ["sh", "-c", "mkdir -p /data/files/.cache && exec node apps/worker/src/main.ts"]
