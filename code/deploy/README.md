# Deployment on the server

Since Thu 12 Nov 2026 the assistant runs on the author's own server `iditechs-2-hetzner` (Hetzner Cloud
cx33: 4 vCPUs, 8 GB, 80 GB, Ubuntu 24.04, address in `../VPS.md`), as the Compose project `rag-assistant`
in `/opt/rag-assistant`. Until that day it ran on the KVM8 (8 vCPUs, 32 GB): the database since Mon 12 Oct
2026, the web application, the walking skeleton, since Thu 15 Oct 2026, and the ingestion worker since
Mon 19 Oct 2026. The move copied the two images, the database volume and the `files` volume unchanged
(the stopped database's files compared equal by checksum, and all 32 tables had the same row counts);
the copy on the KVM8 was deleted the same day. Every measurement under `../docs/runs` was taken on the
KVM8 or the laptop, as each record states, and none was repeated on the new server.

The server is shared with other services: another application with its own PostgreSQL, a mail server,
a photo library and a contacts server, and a Caddy on the host that holds ports 80 and 443. This project
therefore binds to localhost only, carries resource limits (the database 2 CPUs and 4 GB, the web
application 1.5 CPUs and 2 GB, the worker 1 CPU and 2 GB), and keeps its own network and volumes. Nothing
here touches the other services. The limits were written for the KVM8: together (4.5 CPUs and 8 GB) they
are more than this server has to spare, so they cap a runaway container and no longer reserve headroom;
on 12 Nov 2026 the three containers held about 0.3 GB. The application is public since Mon 19 Oct 2026
through a Caddy site block.

| Service | Container | Port on the server | Limit |
|---|---|---|---|
| `db` | `rag-db`, `pgvector/pgvector:0.8.6-pg17` | 127.0.0.1:5433 | 2 CPUs, 4 GB |
| `web` | `rag-web`, `rag-assistant/web:latest`, built on the server from `apps/web/Dockerfile` | 127.0.0.1:3100 | 1.5 CPUs, 2 GB |
| `worker` | `rag-worker`, `rag-assistant/worker:latest`, built on the server from `apps/worker/Dockerfile` | no port | 1 CPU, 2 GB |

## Files on the server

```
/opt/rag-assistant/
  compose.yaml        this folder's compose.yaml, copied as is
  .env                POSTGRES_PASSWORD, JWT_SECRET, OPENROUTER_API_KEY, GENERATOR_MODEL and
                      GENERATOR_PROVIDER, COMPOSE_FILE=compose.yaml   (chmod 600; never in git)
  backup.sh           the nightly dump and volume archive (this folder's backup.sh)
  update-web.sh       unpacks the sources, builds the web and worker images, applies the pending
                      database migrations, replaces the two containers
  src/                the workspace sources the images are built from (written by tools/deploy-web.ps1)
  backups/            nightly pg_dump and files archive, kept for seven days (cron, root)
```

Volumes: `pgdata` (the database) and `files` (mounted at `/data/files` in `web` and `worker`, the data
volume of Section 11: the original file and the block file of every document version under
`documents/<versionId>/`, the BM25 index files under `bm25/`, and since Tue 27 Oct 2026 the caches
under `.cache/`: the pinned XLM-R tokeniser in `.cache/tokenisers` (`TOKENISER_CACHE_DIR`, set for
both services, because the web application cuts the reranker's documents with it) and the worker's
vector cache in `.cache/embeddings` (`VECTOR_CACHE_DIR`), so that a redeploy neither fetches the
tokeniser again nor pays for a vector twice).

## The worker and the data volume

The worker (`apps/worker`) polls the `IngestionJob` table, runs the jobs the admin page queues
(re-index, fetch now) and the fetch jobs of the schedule, and writes chunks and vectors to the
database and index files to the data volume. It needs `OPENROUTER_API_KEY` in `.env` on the server
for the embeddings; `FETCH_ALLOWED_HOSTS` (default `uni-obuda.hu`) and `FETCH_CONTACT` (the address in
the fetcher's user agent) are optional, as are the `OCR_*` variables (OCR is off without `OCR_MODEL`)
and the `GENERATOR_*` variables it shares with the web service for the source guides.

The frozen snapshot and the evaluation builds are made on the laptop, through the tunnel, because the
corpus (`code/corpus`, local only) and the vector cache (`code/.cache/embeddings`) live there:

```powershell
pnpm --filter @rag/worker cli register-snapshot                                   # once
pnpm --filter @rag/worker cli build --chunk structure-512-64 --embedding e5_large  # one index build
.\tools\sync-files.ps1                                                             # copy FILES_DIR to the files volume
```

`register-snapshot` writes the registry rows and the files of `FILES_DIR` (`code/.cache/files` on the
laptop, set in `code/.env`); `build` writes the chunk rows, the vectors and the BM25 file of one
(chunk configuration, embedding configuration) pair and, for the active chunk configuration, switches
the application to the new generation. `sync-files.ps1` packs `FILES_DIR`, copies it to the server and
unpacks it into the `files` volume with a throwaway container, so that the web application finds the
index file the database names. The worker on the server rebuilds from the files on the volume when a
job asks it to.

## Configuration of the web service

`DATABASE_URL` points at the `db` service over the project's network
(`postgresql://rag:<POSTGRES_PASSWORD>@db:5432/rag`, composed from `.env`), `FILES_DIR` is `/data/files`
and `NEPTUN_MODE` is `live` (since Thu 22 Oct 2026; `NEPTUN_BASE_URL` would name another instance). No Neptun
password is stored: the server wires no credential store, so the table `ModuleCredential` stays empty and
every session links with the student's own login. `JWT_SECRET` was generated on the server and never left it:

```bash
grep -q '^JWT_SECRET=' .env || echo "JWT_SECRET=$(openssl rand -base64 48 | tr -d '\n')" >> .env
```

The OpenRouter key of `.env` reaches the web service as well (since Mon 19 Oct 2026), because the
question is embedded on every request. Registration accepts any e-mail address (the student's decision of
Mon 19 Oct 2026); `REGISTRATION_DOMAINS` in `.env`, a comma-separated list of domains, would limit it. The generator is passed through from `.env`
(`GENERATOR_BACKEND`, `GENERATOR_MODEL`, `GENERATOR_PROVIDER`); the generator is `z-ai/glm-5.3-flash`
on `near-ai/fp8` first and `inceptron/fp8` second (student's decision of Mon 19 Oct 2026 for Inceptron,
Near AI added on Wed 21 Oct 2026 and put first on Thu 22 Oct 2026; `GENERATOR_PROVIDER` takes the
comma-separated list); `GENERATOR_BASE_URL`
and `GENERATOR_API_KEY` are passed through too, for a local server, and `OPENROUTER_BASE_URL` for another
endpoint. The optional knobs of `architecture.md` Section 11 are passed through from `.env` the same way,
with the code's defaults when empty: `FETCH_ALLOWED_HOSTS` and `FETCH_CONTACT` (the type check of a pasted
link), `PUBLIC_RATE_LIMIT`, `PUBLIC_DAILY_MODEL_CALLS`, `PUBLIC_BASE_URL`, `PUBLIC_API_DEPRECATION`,
`PUBLIC_API_SUNSET` and `PUBLIC_API_DEPRECATION_LINK` (the public API), `CHAT_CROSS_LINGUAL`,
`CHAT_UPCOMING_DOCUMENTS` and `CHAT_LANGUAGE_PREFERENCE` (retrieval of the chat). Next.js telemetry is switched off in the image
(`NEXT_TELEMETRY_DISABLED=1`). The image is built on the server: its build downloads the Node.js base
image and the npm packages of the lock file, and sends no project content anywhere.

## Deploying and updating the web application

From the laptop (PowerShell, in `code/`):

```powershell
.\tools\deploy-web.ps1
```

It packs the files git tracks or would track under the workspace paths the two images need (so `.env`,
the key, the corpus and `node_modules` are never sent), copies the archive, `compose.yaml`,
`backup.sh` and `update-web.sh` to `/opt/rag-assistant` with `scp`, and runs
`update-web.sh` there, which:

1. unpacks the archive into `src/` (replacing the previous sources);
2. checks that `JWT_SECRET` is in `.env`;
3. runs `docker compose build web worker`;
4. applies the pending database migrations (since Tue 27 Oct 2026): `prisma migrate deploy` runs in a
   one-off container of the new worker image (`docker compose run --rm --no-deps -w /app/packages/db
   worker ./node_modules/.bin/prisma migrate deploy`), and a failed migration stops the deploy before
   any container is replaced. The worker image installs OpenSSL for Prisma's schema engine and keeps
   the Prisma CLI, a development dependency, because `NODE_ENV=production` is set only after the
   install; the build stage of the web image installs OpenSSL as well (since the afternoon of
   Tue 27 Oct 2026), which Prisma's client generation during the install looks for. The three
   migrations of Tue 27 Oct 2026 (`20261027120000_document_validators`,
   `20261027130000_user_management`, `20261027140000_guide_served_by`) were applied this way;
5. runs `docker compose up -d --no-deps web worker`, so only the web and worker containers are
   recreated and the database keeps running;
6. waits for the web container's health check and prints `GET /api/health` from the server.

The same steps by hand on the server, in `/opt/rag-assistant`: `sh update-web.sh`. To roll back,
keep the previous image under a tag before an update (`docker tag rag-assistant/web:latest
rag-assistant/web:previous`) and point `image:` at it.

## Commands (on the server, in /opt/rag-assistant)

```bash
docker compose ps                     # state and health
docker compose logs db                # database log
docker compose logs web               # application log
docker compose logs worker            # worker log (one JSON line per job)
docker compose up -d --no-deps web    # restart the web application only
docker compose up -d --no-deps worker # restart the worker only
curl -fsS http://127.0.0.1:3100/api/health
docker exec rag-db psql -U rag -d rag -c "select extversion from pg_extension where extname = 'vector'"
sh backup.sh                          # what the cron job runs
```

A migration can still be applied by hand from the laptop with `pnpm --filter @rag/db migrate` through
the tunnel (`../README.md`); the deploy makes that step unnecessary.

`docker compose up -d` without a service name would also apply any change of the `db` section; the
`db` section is changed only on purpose, and `--no-deps web` is used for application updates.

## Backups

Root's crontab runs `15 3 * * * /opt/rag-assistant/backup.sh`. It writes
`backups/rag-<date>.sql.gz` (`pg_dump --compress=gzip:6`) under a temporary name, renames it only
when the dump succeeded, and deletes dumps older than seven days. Since Mon 19 Oct 2026 it also
writes `backups/files-<date>.tar.gz`, an archive of the `files` volume (the original files, the block
files and the BM25 index files) made by a throwaway container that mounts the volume read-only, kept
for seven days as well; the dump and the archive of one night belong together, because the database
names the index generation the archive holds. Until Thu 15 Oct the crontab line
held the date as literal text (`rag-2026-10-12.sql.gz`), so each night overwrote the same file; the
script replaced it that day. A restore is checked by `restore-check.sh`, which the storage
acceptance test runs (`../docs/storage-test.md`, criterion K1): it restores a dump into a scratch
database in the same container, compares the rows and drops the scratch database.

## Reaching it from the laptop

No Docker runs on the laptop. An SSH tunnel forwards the database port, and with `-Web` also the
web application:

```powershell
.\tools\tunnel.ps1          # 127.0.0.1:5433 -> database
.\tools\tunnel.ps1 -Web     # also 127.0.0.1:3100 -> web application (http://localhost:3100)
.\tools\tunnel.ps1 -Stop
```

The equivalent command is `ssh -i <SERVER_SSH_KEY> -N -L 5433:127.0.0.1:5433 -L 3100:127.0.0.1:3100 root@<SERVER_HOST>`
(`SERVER_HOST`, `SERVER_USER` and `SERVER_SSH_KEY` of `../.env`, which the scripts read).
With the tunnel open, `DATABASE_URL` in `../.env` points at `127.0.0.1:5433`, and Prisma, the
worker, the tests and the storage acceptance test use it like a local database.

## Resource use

The server is checked before each build week: `df -h /` (the thesis stack needs a few GB: images,
the database, the snapshot documents, the index files and seven nightly dumps) and `docker stats`
during the index builds. The image build runs outside the containers' limits for a few minutes, so
it is started when the server's load is low. Latency sessions record the server's load average
beside the figures.

## The proxy site block

The application is public at https://uni-context-agent.iditechs.com since the evening of Mon 19 Oct 2026,
on the student's word, ahead of the week 10 of the plan.

Since Thu 12 Nov 2026 the site block is in the Caddyfile of the server's own Caddy
(`/etc/caddy/Caddyfile` on `iditechs-2-hetzner`, a system service that also serves the other sites of
the server). Caddy obtains and renews the certificate and forwards every request to the web container's
localhost port, `127.0.0.1:3100`; it compresses responses, caps the request body (52 MB for the
uploads of the admin page, 2 MB for every other request), sets the security headers and allows a
response 300 s to start, for the streamed chat. `caddy-site.example` holds the block.
After an edit: `caddy validate --config /etc/caddy/Caddyfile && systemctl reload caddy`. The DNS record
`uni-context-agent.iditechs.com` is an A record for the server's address, DNS-only, at Cloudflare
(`VPS.md`). To withdraw it, remove the block and reload.

Until 12 Nov 2026, on the KVM8, the block was in the Caddyfile of that server's mail stack, a Caddy in
a container, and an override file (`compose.proxy.yaml`, removed with the move) attached the web
container to that Caddy's network. The block itself is the same on both servers apart from the
upstream address. The site block sends `Referrer-Policy: same-origin`: with `no-referrer` browsers
send `Origin: null` on form posts, which the CSRF check refuses.

## Accounts

Students register themselves on the site, and every account changes its own password on the profile
page with the current one. A new administrator account is created only with the `create-user`
script of the web application, from `code/` with the tunnel open (the password is read from standard
input, so it stays out of the shell history; at a terminal it is typed without echo and asked twice):

```bash
pnpm --filter @rag/web create-user <email> administrator
```

The same script sets a new password for an existing account and ends all of its sessions; an address
that already has an account is refused with a message:

```bash
pnpm --filter @rag/web create-user --reset-password <email>
```

Since Tue 27 Oct 2026 the same is done in the browser under Accounts in the admin area
(`/admin/users`): an administrator sets a new password for an account, which is the way back into an
account whose password is forgotten, because the server sends no e-mail; changes its role (a student
made an administrator, or the reverse); or removes it with everything stored under it. Each of these
ends every session of the account and is recorded in the history under the subject `user`. The last
administrator can be neither demoted nor removed, and an administrator's own role and account are
changed only by another administrator. The Ratings tab (`/admin/ratings`) lists the ratings with their
comments, questions and answers, without anything that names the account.

The first administrator, `administrator@example.org`, was created this way on Mon 19 Oct 2026; its password is
in `code/VPS.md`, which is never committed.

## Source archive of the thesis

The source archive supplied with the thesis is served by the web application under
`/archive/<name>`, from the folder `archive/` of the data volume (`FILES_DIR`). Only a plain file name
ending in `.zip` is accepted; the address needs no login, because the thesis portal takes a link,
and it is kept out of search engines (`robots.txt` and `X-Robots-Tag`). The archive is built on the
laptop with `python tools/make_archive.py <zip>` from the project root, which masks the author's
identifiers and the account addresses, then copied in:

```
scp -i <key> <zip> <user>@<host>:/opt/rag-assistant/archive-upload.zip
D=$(docker exec rag-web printenv FILES_DIR)
docker exec -u root rag-web mkdir -p "$D/archive"
docker cp /opt/rag-assistant/archive-upload.zip rag-web:"$D/archive/<name>.zip"
docker exec -u root rag-web chmod 644 "$D/archive/<name>.zip"
rm /opt/rag-assistant/archive-upload.zip
```

A replacement under the same name takes effect at once; the volume keeps it across deployments.

## Managing sources

Everything the assistant answers from is a source: a web page, a PDF, a Word file, a spreadsheet, a
pasted text, or a website whose linked pages and files become its child sources. An administrator
manages them on the Sources page of the admin area (`/admin/sources`), one flat list. The sources the
evaluation uses are ordinary rows with a small lock: they are read-only.

- **Add a source.** "Add source" opens a dialog with three ways:
  - *Upload a file*: PDF, DOCX, XLSX, HTML, TXT or MD, at most 50 MB. The content must match the type.
    No address is asked: the file is served at `<PUBLIC_BASE_URL>/sources/<id>/file`, which answers
    cite. The worker parses and indexes it, and it is served at the switch.
  - *Paste a link*: the address only, with an optional title and tags. The address must be on the
    allowed hosts (`FETCH_ALLOWED_HOSTS`); the assistant finds out whether it is a web page, a PDF, a
    Word file, a spreadsheet or a text file, says so in the confirmation, and queues its first fetch.
    A link is one source; to follow a page's links, tick "Follow its links" on its page afterwards,
    or use Discover sources.
  - *Paste text*: a title and the text (plain text or Markdown, at most 200,000 characters). It is
    served as a page at `<PUBLIC_BASE_URL>/sources/<id>` and stays internal (since Tue 27 Oct 2026 every
    signed-in account can open it, because the chat cites it to students; an anonymous visitor
    cannot, and the public API never serves it) unless "Public" is ticked or the source is made
    public later on its page.
- **A source's page** shows its guide (a short summary and the key topics, written by the worker after
  indexing), its metadata (an edited field is locked against the fetcher), whether the public API may
  serve it, its versions, tags, jobs and history, and the actions: approve or exclude, retry a failed
  parse, re-index, fetch now, enable or disable, upload a new version.
- **Delete a source** (Tue 27 Oct 2026): Delete on its row of the list or on its page, after a question
  that names it. It goes with everything stored for it (a website with every source found on it), and
  an index job of the whole corpus rebuilds the BM25 file when served content went. A source the
  evaluation uses has no button, and the route refuses it and any source that a document of the
  evaluation names as its other-language version; a source
  whose job is running is deleted once the job has finished. A stored file the web application cannot
  remove is left to the weekly cleanup.
- **Source guides of the frozen snapshot** are written once from the laptop, never on deploy:
  `pnpm --filter @rag/worker cli guides --frozen` prints the estimate, and
  `pnpm --filter @rag/worker cli guides --frozen --apply --max-usd 0.50` writes them. The worker writes
  the guides of every other source by itself after their indexing.
- **Discover sources.** "Discover sources" beside "Add source" leads to the discovery runs
  (`/admin/discover`). Type a topic in Hungarian or English and start a run; the worker runs it within a
  few minutes, reading the sitemaps of the allowed hosts and at most 300 pages. Reload the run's page to
  see the candidates, the most relevant first, filtered by type and status, each with its snippet and a
  link to open it. Accept opens a form for its name, its kind (web page, file, or website for a page whose
  links lead to sources), category, programmes and tags; "Accept selected" adds every ticked candidate
  with shared settings. An accepted candidate becomes a source and its fetch is queued; a rejected one is
  not proposed again for the same topic. One run at a time, at most twenty a day, from the admin page
  and, since Tue 27 Oct 2026, from the command line as well:
  `pnpm --filter @rag/worker cli discover --topic "<topic>" [--max-pages N] [--include-rejected]`, or
  `cli discover --run <id>` for a queued run (a running run is taken only once its job has stopped).
- **Switch to a built configuration.** Once the evaluation has selected the production configuration,
  `pnpm --filter @rag/worker cli activate --configuration <id|name> [--embedding <id|name>] [--generation N]`
  makes it active (Tue 27 Oct 2026): under the lock of the active row it checks that every served version
  has chunks and vectors of the configuration and that the BM25 file holds them, then switches in one
  transaction; it builds nothing (`../docs/architecture.md`, Section 5.7).
- **Deploy the web application and the worker together** for the sources build (migration
  `20261021090000_sources`): an older worker cannot run a discovery or parse a pasted text, and an older
  web image cannot read the new job stages.
