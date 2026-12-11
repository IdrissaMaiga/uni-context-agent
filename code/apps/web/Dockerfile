# Production image of the web application (architecture.md, Section 11; deploy/README.md).
# Built on the server from the workspace root (code/) as the build context:
#   docker compose build web        (in /opt/rag-assistant, context ./src)
# The build stage installs the workspace from the lock file and runs `next build`, whose standalone
# output holds the server and only the node_modules it traces; the runtime stage copies that
# output and runs it as the unprivileged node user. No secret is needed at build time: the
# configuration is read from the environment at request time.

ARG NODE_IMAGE=node:24.21.0-bookworm-slim

FROM ${NODE_IMAGE} AS build
ENV NEXT_TELEMETRY_DISABLED=1 \
    PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH
# OpenSSL, which Prisma's client generation of the install looks for
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
RUN npm install --global pnpm@12.10.1 --no-fund --no-audit
WORKDIR /app
# Dependencies first, from the lock file alone, so a change of the sources reuses this layer
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
RUN pnpm fetch
COPY . .
RUN pnpm install --offline --frozen-lockfile
RUN pnpm --filter @rag/web build

FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3000 \
    FILES_DIR=/data/files \
    TOKENISER_CACHE_DIR=/data/files/.cache/tokenisers
WORKDIR /app
COPY --from=build --chown=node:node /app/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /app/apps/web/.next/static ./apps/web/.next/static
# The public files (the logo) are not part of the standalone output
COPY --from=build --chown=node:node /app/apps/web/public ./apps/web/public
# The data volume (original documents, BM25 index files and the tokeniser cache of the reranker,
# which the worker shares; the path of the source files in the standalone build is not the
# workspace's, so TOKENISER_CACHE_DIR names it); a new named volume takes this owner
RUN mkdir -p /data/files/.cache && chown -R node:node /data/files
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/api/health').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "apps/web/server.js"]
