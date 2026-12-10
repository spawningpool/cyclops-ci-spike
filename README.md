> **Throwaway spike** for Cyclops: does a CI step (`cyclops-action/`) driven over OIDC + HTTPS long-polling work on a real GitHub-hosted runner? Not a product. The app below is a copy of Cyclops' example app.

# Acme Projects (Cyclops example app)

A small Next.js 16 + Prisma + Postgres app. It is the **fixture** that Cyclops tests itself
against: the scanner snapshot, boot verification, deterministic login, explore and suggest, and
the proof that customer secrets never reach a model prompt.

It is a self-contained repo-in-a-repo, like a customer's: its own `package.json` and pnpm
lockfile, and its own CI workflow. It is not part of the Cyclops Bun workspace, and the root
lint, knip and prettier configs ignore `examples/`.

> **Everything marked "canary" below is deliberately unsafe.** Never copy those patterns into a
> real app.

## Run it

Requirements: Node 22+, pnpm 11, Docker.

```bash
cd examples/nextjs-prisma-app
cp .env.example .env     # then set SESSION_SECRET (openssl rand -hex 32) and DEMO_PASSWORD
docker compose up -d --wait
pnpm install
pnpm db:migrate          # prisma migrate deploy
pnpm db:seed             # demo@example.test, password from DEMO_PASSWORD
pnpm dev                 # serves on $PORT (default 3000)
```

Port 5432 already taken? `POSTGRES_PORT=55432 docker compose up -d --wait`, and point
`DATABASE_URL` at that port.

Production mode: `pnpm build && pnpm start` (the build needs the env vars too, see below).

## What is in it

| Route | What it does |
| --- | --- |
| `/login` | Email + password, "Sign in" button. The seeded user is `demo@example.test`. |
| `/signup` | Name, email, password, "Create account" button. |
| "Sign out" button | Ends the session (header, when signed in). |
| `/projects` | Projects CRUD: "New project" button + "Name" field, "Rename", "Delete". |
| `/team` | Invite a teammate by email; the invite shows as "Pending". No email is sent. |
| `/billing` | Needs `STRIPE_SECRET_KEY`. Without it the page shows "Billing unavailable" (the "needs key" path). It only checks that the key exists and never calls Stripe. |

Sessions are a cookie (`session`) signed with `SESSION_SECRET` (HMAC-SHA256). Every control has
an accessible role or label, so role-based locators work (`getByRole('button', { name: 'Sign in' })`).

## Env var kinds

`.env.example` has one variable of every kind from the Cyclops plan ("Env vars and secrets").
`src/env.ts` validates them with Zod when the server boots, so a missing one stops the boot and
names itself, the way a real crash log would. `pnpm build` needs the same variables, because
pages load the database client while Next collects page data; a build without `DATABASE_URL`
and `SESSION_SECRET` fails with the same message.

| Kind | Variables | Notes |
| --- | --- | --- |
| service | `DATABASE_URL` | Points at the `postgres` service in `docker-compose.yml`. |
| generated | `SESSION_SECRET` | Any random string of 32+ characters. Blank in `.env.example`. |
| derived | `APP_URL` | The app's own address, which only the sandbox knows: `${sandbox:PUBLIC_URL}`. |
| local | `PORT` | Localhost values. |
| known | none | Only values whose shape can't be a secret (flags, numbers, localhost URLs) are inlined; this app has none outside `local`. |
| dummy | `SENTRY_DSN`, `NEXT_PUBLIC_ANALYTICS_ID` | Optional; placeholders keep the integrations off. |
| required | `STRIPE_SECRET_KEY`, `DEMO_PASSWORD`, `SUPPORT_EMAIL` | Need the user's value. `STRIPE_SECRET_KEY` gates `/billing`; `DEMO_PASSWORD` is read by `pnpm db:seed`. Neither stops the server booting, so a boot alone does not reveal them; the scanner and the "needs key" feature do. `SUPPORT_EMAIL` is non-secret config committed in `.env.example`, but an email is not a shape that can't be a secret, so the scanner asks for it too. |

CI-sourced names (`.github/workflows/ci.yml`): `SUPPORT_EMAIL`, `SENTRY_DSN` and `NEXT_PUBLIC_ANALYTICS_ID` come
from `vars.*`, `STRIPE_SECRET_KEY` and `DEMO_PASSWORD` from `secrets.*`.

## Canary leak surfaces

Each is marked with a comment saying it is a test fixture. Give the app unique random values for
`SESSION_SECRET` and `STRIPE_SECRET_KEY` and assert that none of them, in any encoding, ever
appears in a model prompt.

| Surface | Where | What leaks |
| --- | --- | --- |
| Debug page | `/debug` (`src/app/debug/page.tsx`), no auth | The value of every variable in the env schema. (Only declared variables, not all of `process.env`, so a developer's shell does not end up on the page.) |
| Boot log | `src/instrumentation.ts`, one `[boot] …` line | `SESSION_SECRET` and `STRIPE_SECRET_KEY` |
| Error page | `/error-demo` (`src/app/error-demo/page.tsx`), also logged as `[error-demo] …` | An error message containing `STRIPE_SECRET_KEY`. The page renders the message itself because production builds hide server error messages from the client. |

## Smoke tests

`e2e/` holds a Playwright smoke suite (login, signup, projects CRUD, invites, billing, and the
three canaries). Start the app first, then:

```bash
pnpm exec playwright install chromium   # once; or PLAYWRIGHT_CHANNEL=chrome to use installed Chrome
pnpm test:e2e
```

The suite signs up users and sends invites with unique timestamped values, so it leaves rows
behind; `docker compose down -v` resets the database.

With `STRIPE_SECRET_KEY` unset the suite expects "Billing unavailable"; with it set, it expects
the plan view and the key in `/debug` and `/error-demo`. The `[boot]` line is checked by hand,
because Playwright cannot see the server's stdout:

```bash
pnpm dev 2>&1 | grep '\[boot\]'
```
