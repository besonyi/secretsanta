# SantaCircle

A private Secret Santa for a group of friends. Someone signs up with a nickname and password and
creates a **circle**. They become its **organizer** and also take part in the draw. They set an
optional gift budget and post the circle's one **join link** in their group chat. Anyone with
an account who opens it can join until the draw (the organizer can pause the link, replace it,
or remove someone who shouldn't be there). They add **exclusions** ("these two don't give to
each other") and run the **draw**. Each participant then sees only the person they give to and
that person's wishlist. The organizer sees who has joined and whether the draw has run, but never
the assignments or anyone's wishlist, not even their own recipient outside their participant
page. A participant who loses access to their account gets a personal, single-use **restore
link** from the organizer (see [ADR 0003](docs/adr/0003-shared-join-link.md)).

The interface is in Russian, Romanian and English (`ru`, `ro`, `en`) and is built for phones
(360 px wide and up).

Stack: Next.js 16 (App Router), TypeScript, Tailwind CSS 4, Prisma 7 with PostgreSQL, deployed as
a Render Web Service with Render Postgres. Terms are defined in [`GLOSSARY.md`](GLOSSARY.md),
design decisions are in [`docs/adr/`](docs/adr), and the full spec (in Russian) is in
[`AGENTS.md`](AGENTS.md).

## Local setup

You need Node.js 24 to 26 (`engines`: `>=24 <27`) and Docker.

1. **Start PostgreSQL** in Docker, on a local-only port:

   ```sh
   docker run -d --name santa-pg -p 127.0.0.1:55432:5432 \
     -e POSTGRES_USER=santa -e POSTGRES_PASSWORD=santa -e POSTGRES_DB=santa_dev \
     postgres:17-alpine
   docker exec santa-pg createdb -U santa santa_test
   docker exec santa-pg createdb -U santa santa_e2e
   ```

2. **Create `.env`** from the example and adjust it if your database differs:

   ```sh
   cp .env.example .env
   ```

   | Variable | Used by | Notes |
   | --- | --- | --- |
   | `DATABASE_URL` | app, `db:migrate` | Development database. |
   | `APP_ORIGIN` | app | Public origin without a trailing slash. Mutating requests with a different `Origin` are rejected. Locally `http://localhost:3000`. |
   | `TEST_DATABASE_URL` | integration tests | Must differ from `DATABASE_URL`. The tests wipe it. |
   | `E2E_DATABASE_URL` | e2e tests | Must differ from `DATABASE_URL`, and its name must contain `e2e` or `test`. The suite wipes it. |

3. **Install, migrate, run:**

   ```sh
   npm ci              # also runs `prisma generate` (postinstall)
   npm run db:migrate  # prisma migrate deploy against DATABASE_URL
   npm run dev         # http://localhost:3000
   ```

## npm commands

| Command | What it does | Needs |
| --- | --- | --- |
| `npm ci` | Installs exact versions from `package-lock.json`, then runs `prisma generate`. Dependency install scripts are allowed only through `allowScripts` in `package.json` (currently Prisma's). | Node 24+ |
| `npm run dev` | Next.js dev server on port 3000. | `DATABASE_URL` (migrated), `APP_ORIGIN` |
| `npm run build` | Production build. | Generated Prisma client |
| `npm run start` | Serves the build on `0.0.0.0:$PORT` (default 3000), with `NODE_ENV=production`. | A build, `DATABASE_URL`, `APP_ORIGIN` |
| `npm run lint` | ESLint over the repo. | — |
| `npm run typecheck` | `next typegen` + `tsc --noEmit` (includes tests and `playwright.config.ts`). | — |
| `npm test` | Unit and integration tests once (no watch mode). | `TEST_DATABASE_URL` |
| `npm run test:unit` | Unit tests only (draw algorithm, i18n, UI helpers). | — |
| `npm run test:integration` | API and database tests. Each run resets the test database's schema and applies the migrations. | `TEST_DATABASE_URL` |
| `npm run test:e2e` | Playwright end-to-end tests in desktop Chromium and a 360×800 phone profile. Builds the app and starts it on port 3100 against `E2E_DATABASE_URL`, which it wipes and migrates first. | `E2E_DATABASE_URL`, Playwright Chromium (`npx playwright install --with-deps chromium`), port 3100 free |
| `tests/e2e/run-in-docker.sh` | The same suite inside the `mcr.microsoft.com/playwright:v1.65.2-noble` image, for machines that can't run Chromium natively. Extra arguments go to `playwright test`, e.g. `--project=phone`. | Docker, `npm ci` done on a Linux x64 host, `E2E_DATABASE_URL` reachable from the host network |
| `npm run db:migrate` | `prisma migrate deploy` against `DATABASE_URL`. | `DATABASE_URL` |

E2E options: `E2E_WORKERS` (default 2) and `E2E_REUSE_SERVER=1` to reuse a server you already
started on port 3100. If you do, start it with `APP_ORIGIN=http://localhost:3100` and
`DATABASE_URL=$E2E_DATABASE_URL`. The suite works within the app's in-memory rate limits by
giving each simulated person its own `X-Forwarded-For` address.

What the e2e suite covers (`tests/e2e/`, each spec in both the desktop and phone projects
unless noted):

| Spec | Scenario |
| --- | --- |
| `happy-path` | Organizer signs up, creates a circle and takes the join link from the manage screen; three people open the same link, sign up inline and join (the token leaves the address bar and never appears in a request URL); exclusion, draw, everyone sees one valid recipient on a phone; no wishlists or assignments reach the organizer, and the participant API never carries the join token. |
| `join-link` | Invalid links; pause (notice before sign-in, joining refused) and resume; replacing the link (old one invalid, new one works); the drawn state; a member opening the link again ("already in", with a link to the circle). |
| `removal` | Removing a participant before the draw, with the confirm step; they lose the circle and their exclusions; the organizer can't remove themselves. |
| `restore-access` | A restore link after the draw moves the place (and recipient) to a new account; the old account loses the circle; the link works once. |
| `draw` | Fewer than three participants blocks the draw; a repeat draw reports "already happened". |
| `locales` | A short flow in ru, ro and en through the header's language menu; the menu keeps the path and saves the choice. |
| `phone` (phone only) | Landing, sign-up, create, manage, invite and participant screens at 360 px: no horizontal scroll, tap targets at least 44×44, inputs at 16 px or more, a one-row signed-in header, the sticky bottom bar clear of the focused last field. |
| `pwa` | Manifest, icons, theme colour; page titles name the app once. |
| `accessibility` | Visible focus ring on keyboard focus. |

Tests read the join link from the manage screen's read-only "Circle link" field, not from the
clipboard (headless Chromium has no `navigator.share`, so Share falls back to copying).

## Deploying to Render

`render.yaml` is a Render Blueprint for one Node web service and one Render Postgres database,
both in **Frankfurt** (the closest region to Moldova and Romania). The service and database
must be in the same region so the app can use the database's internal URL.

### What the Blueprint sets up

- **Web service** `santacircle` (`runtime: node`, plan `0.5c-512mb`)
  - Node pinned with `NODE_VERSION=24`.
  - Build: `npm ci && npx prisma generate && npm run build`.
  - Pre-deploy: `npx prisma migrate deploy`.
  - Start: `npm run start`, which listens on `0.0.0.0:$PORT`.
  - Health check: `GET /api/health`. It runs `SELECT 1` with a 2-second timeout and returns 200 or 503.
- **Postgres** `santacircle-db` (plan `0.1c-256mb`, Postgres 18), reachable only over Render's private network (`ipAllowList: []`).
- **Environment**
  - `DATABASE_URL` comes from the database's internal connection string.
  - You enter `APP_ORIGIN` yourself when the Blueprint is created (`sync: false`).
  - Do **not** set `NODE_ENV=production` on the service. With it, `npm ci` skips devDependencies (Prisma CLI, Tailwind, TypeScript) and the build fails. `next start` sets it at runtime.

The pre-deploy command only runs on **paid** web service plans. Check plan names and prices in
the Render dashboard before you create anything, because every resource in the Blueprint is billed.

### Step by step

1. Push the repository to GitHub or GitLab. Make sure `package-lock.json` is committed.
2. In the Render dashboard choose **New → Blueprint** and select the repository and branch.
   Render reads `render.yaml`.
3. When asked for `APP_ORIGIN`, enter the service's public HTTPS origin with no trailing slash,
   e.g. `https://santacircle.onrender.com`. Render shows the exact `onrender.com` host once the
   service exists. If it differs from what you entered, or you add a custom domain later,
   update `APP_ORIGIN` under **Environment** and redeploy. Until it matches, every sign-up,
   sign-in and other change fails with a CSRF error.
4. Apply the Blueprint. Render creates the database, builds the service, runs
   `prisma migrate deploy` in the pre-deploy step, starts the service and waits for
   `/api/health` to return 200 before routing traffic to it.
5. Work through the post-deploy checklist below.

### Running migrations without a pre-deploy step

On a free web service (or if you remove `preDeployCommand`), migrations don't run on their own.
Run them as a controlled step **before** deploying code that needs them:

1. Test the migration first on a separate database, e.g. a local copy or a throwaway Render
   Postgres: `DATABASE_URL=<that db> npx prisma migrate deploy`, then run the app against it.
2. Get the production database's **external** connection string from the Render dashboard. Add
   your current IP to the database's access control temporarily (the Blueprint allows internal
   connections only).
3. From a checkout of the commit you're about to deploy:
   `DATABASE_URL='<external connection string>' npx prisma migrate deploy`
   (or the same command from the service's **Shell** tab, where the internal `DATABASE_URL` is
   already set).
4. Check `npx prisma migrate status`, remove your IP from the allow list, then deploy.

### Before changing the production schema

- **Back up first.** Confirm that a recent Render Postgres backup or recovery point exists (or
  take a `pg_dump`) before applying any migration that changes or removes existing data.
- **Keep the schema compatible with the running version.** Migrations run before the new
  version starts, and if the deploy fails the old version keeps serving traffic on the new schema.
  Prefer additive changes (new nullable columns, new tables). Split destructive changes
  (drop or rename a column, tighten a constraint) over two deploys: first ship code that no
  longer uses the old shape, then remove it.
- **Rolling back the app doesn't roll back the database.** Prisma migrations here are forward-only.
  A Render rollback redeploys old code against the current schema, so undoing a migration
  means writing a new migration or restoring from a backup.

### Post-deploy checklist

- [ ] The site opens over **HTTPS** at the `APP_ORIGIN` address, and `http://` redirects to `https://`.
- [ ] `curl -i https://<host>/api/health` returns `200` with `{"ok":true,"data":{"status":"ok"}}`.
- [ ] The deploy log shows `prisma migrate deploy` succeeded (or `npx prisma migrate status` against production says the schema is up to date).
- [ ] Sign-up sets the session cookie: in dev tools the cookie is `__Host-santa_session` and is `Secure` and `HttpOnly`.
- [ ] A **private test circle end to end**, using throwaway accounts in separate browser profiles (one on a phone):
  - create the circle;
  - copy the circle's join link and open it from 2 other accounts;
  - check the address bar loses the `#…` token;
  - join with wishlists;
  - pause the link, check the invite page says so, then resume it;
  - add an exclusion and run the draw;
  - check each account sees exactly one recipient;
  - check the manage screen shows no wishlists or pairs.
- [ ] Switch languages (ru / ro / en) on a few screens.
- [ ] Delete the test circle from its manage screen.
- [ ] Note in your deploy log what was checked and what is still to do.

## Self-hosting with Docker (TriCore on `home`)

`compose.yaml` runs two services: `web` (built from the `Dockerfile`, port 3000) and `db`
(Postgres 17, data in the `db-data` volume, reachable only from `web`). On start, `web` applies
migrations (`prisma migrate deploy`) and then runs `next start`. Its health check calls `/api/health`.

```sh
POSTGRES_PASSWORD=... APP_ORIGIN=http://localhost:3000 docker compose up -d --build
```

Variables (all optional, with defaults):

| Variable | Default | Notes |
| --- | --- | --- |
| `POSTGRES_PASSWORD` | `change-me-santa` | Set your own before the first start. The database keeps the password it was created with. |
| `APP_ORIGIN` | `http://secretsanta.lab` | The exact address people open. Mutating requests are refused when `Origin` doesn't match. |
| `TRUSTED_PROXY_HOPS` | `1` | Proxies that append to `X-Forwarded-For` (Caddy: 1). |

With an `http://` `APP_ORIGIN`, session cookies are sent without `Secure` (browsers drop `Secure`
cookies on plain http). That's fine on a private network such as Tailscale. Use `https://` for
anything public.

**TriCore:** Projects → *New project* → `https://github.com/besonyi/secretsanta`. Set the branch
in the project settings if it isn't the default. Before the first deploy, add the variable
`POSTGRES_PASSWORD` (secret). TriCore picks `web` as the web service (the only one with an exposed
port) and serves it at `http://secretsanta.lab`. The database volume survives redeploys and
rollbacks. It isn't backed up: dump it with
`docker exec tricore-secretsanta-db-1 pg_dump -U santa santa > santa.sql`.

## Security notes

- Passwords are hashed with argon2id. Session, join-link and restore-link tokens are 32 random
  bytes. Session and restore-link tokens are stored only as hashes; a circle's join-link token is
  stored as is, so the organizer can copy or share it again at any time. Sessions last 90 days
  (extended on use), are revoked on sign-out and live in an `HttpOnly`, `SameSite=Lax` cookie:
  `__Host-` and `Secure` in production.
- Join and restore links carry the token in the **URL fragment** (`/en/invite#<token>`), which
  browsers never send to the server. Proxy and platform logs therefore never see it. The page
  sends the token in a POST body and removes it from the address bar right away.
- The **join link** can reach strangers if it leaks from the group chat. It works only while the
  circle is open and the link is active. The organizer can pause it, replace it (the old link
  stops working at once) and remove anyone before the draw. A removed person can rejoin while
  the link stays the same, so replace it if they shouldn't.
- A **restore link** is personal: it works once, expires after 14 days, and is superseded by a
  newer restore link for the same place. Accepting it moves the place, with wishlist and
  recipient, to the accepting account.
- Every mutating API request must carry an `Origin` equal to `APP_ORIGIN`. API responses are
  `Cache-Control: no-store` and `Referrer-Policy: no-referrer`, and pages set
  `<meta name="referrer" content="no-referrer">`.
- No analytics, trackers or third-party scripts. Every request the app makes goes to its own origin.
- Server logs record no tokens, passwords, wishlists or pairs.
- Assignments and wishlists never appear on the organizer screen or in any shared API response.

## Known limits

- **Rate limits are in memory** on one instance. They reset on every restart or deploy and
  aren't shared between instances, so run a single instance. The per-IP limits key on the
  `X-Forwarded-For` entry appended by the last trusted proxy, counted from the right
  (`TRUSTED_PROXY_HOPS`, default 1), so a client can't dodge them by adding entries in front.
  Render doesn't document how many proxies append to the header: after deploying, check that
  two people on different networks don't share a limit, and raise `TRUSTED_PROXY_HOPS` if they do.
- **No email.** Nobody gets notified: the organizer shares the join link (and any restore link)
  themselves.
- **No password reset.** A participant who forgets their password asks the organizer to
  **Restore access**. That creates a restore link which moves their place, with wishlist and
  recipient, to a new account. The old account loses the circle.
- **An organizer who forgets their password has no way back.** Nobody can restore the
  organizer's own place, and there is no admin. The circle stays usable for everyone else.
  Running a new draw means creating a new circle.
- **Nobody leaves after the draw.** Participants can be removed only while the circle is open.
- Out of scope for the MVP: account deletion and redrawing.
