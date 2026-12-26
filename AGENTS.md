<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.

<!-- END:nextjs-agent-rules -->

# SCL — Agent Guide

This file is the shared source of truth for **every** AI agent working in this repo
(Claude Code, Cursor, Copilot, etc.). Read it before writing code. `CLAUDE.md` and
`.cursor/rules/` both point back here.

## What we're building

**SCL (Sports Capper Leaderboard)** — a marketplace where sports cappers sign up, log every
play, earn a **verified, auto-graded track record**, climb a public leaderboard, and sell
packages to followers. We are building a product that competes with established capper
platforms from day one: fast, polished, mobile-first, and trustworthy.

The bar: **every screen should look and feel like a top-tier modern SaaS product.** If a
change makes the app slower, less accessible, or less polished, it's wrong.

## Stack (do not swap without an OWNER decision)

- **Next.js 16** App Router + **React 19** + **TypeScript** (strict)
- **Tailwind CSS v4** + **shadcn/ui** (Base UI primitives) + `next-themes` (dark default)
- **Prisma 6** + **PostgreSQL** (Supabase) — SCL lives in the isolated **`scl`** schema
- **Auth.js (NextAuth v5)** — credentials + email verification; `CAPPER` / `ADMIN` roles
- **TanStack Query** (client data) + **TanStack Table** (grids/leaderboard)
- **react-hook-form + Zod** (forms + validation; share Zod schemas client & server)
- **Recharts** (charts), **Motion** (animation), **lucide-react** (icons)

## Architecture & conventions

- **App Router only.** Server Components by default; add `"use client"` only when you need
  interactivity, hooks, or browser APIs. Keep client bundles small.
- **Data access on the server.** Query Prisma in Server Components, Route Handlers, or
  Server Actions — never expose the DB client to the browser. Import the singleton from
  `@/lib/prisma`.
- **Folder layout:**
  - `src/app/` — routes. Group by audience: `(marketing)`, `(auth)`, `(capper)`, `(admin)`.
  - `src/components/ui/` — shadcn primitives (generated; avoid hand-editing).
  - `src/components/` — app-specific composed components.
  - `src/lib/` — server/util modules (`prisma.ts`, `auth.ts`, validation schemas, odds, grading).
  - `prisma/` — schema + migrations.
- **Validation:** define a Zod schema per input; reuse it in the form (`react-hook-form` +
  `@hookform/resolvers/zod`) and again on the server before any DB write. Never trust client input.
- **Forms/mutations:** prefer **Server Actions** for writes; use Route Handlers for webhooks
  and third-party callbacks. Always return typed, user-safe errors.
- **Money & odds:** odds are American integers (e.g. `-110`, `+150`); units/stakes are
  `Decimal(10,2)`. Centralize P/L math in `src/lib/grading` — never inline payout math in a component.
- **Naming:** components `PascalCase`, files `kebab-case.tsx`, hooks `use-*.ts`,
  server actions `*.action.ts`, Zod schemas `*.schema.ts`.

## Design system & product docs (read before building UI)

The visual law and product foundation live in `docs/` — `SCL_DESIGN_CONTRACT.md` (tokens,
typography, motion), `SCL_COMPONENT_SYSTEM.md` (the SCL-native components in
`src/components/scl/`), `SCL_PHASE_1_PRODUCT_SPEC.md` (pages + IA), `SCL_UI_QUALITY_CHECKLIST.md`
(the gate), plus mobile-first, a11y/perf, data-contract, competitor, and agent-workflow docs.
**Build features from `src/components/scl/*`, not raw shadcn.**

## UI / UX rules (this is how we compete)

- **shadcn uses Base UI, not Radix.** Polymorphism is the **`render` prop**, NOT `asChild`.
  Example: `<Button render={<Link href="/x" />}>Label</Button>`.
- **Mobile-first.** Build the small-viewport layout first, enhance with `sm:`/`md:`/`lg:`.
  Tap targets ≥ 44px. No horizontal overflow. Test at 375px width.
- **Use design tokens**, never hard-coded colors. Use `bg-background`, `text-foreground`,
  `text-muted-foreground`, `border-border`, `bg-primary`, etc. Respect light & dark.
- **Accessibility is non-negotiable:** semantic HTML, labelled inputs, `aria-*` where needed,
  visible focus states, keyboard navigable. Icons that convey meaning get `aria-label`.
- **Loading & empty & error states for every async surface.** Use `Skeleton` for loading,
  a thoughtful empty state, and inline errors. Use `sonner` (`toast`) for action feedback.
- **Motion is subtle.** Use `motion` for micro-interactions and page transitions; never
  block interaction or cause layout shift. Respect `prefers-reduced-motion`.
- Prefer existing shadcn components; add new ones with `npx shadcn@latest add <name>`.

## Quality bar (must pass before a PR)

Run and keep green:

```bash
npm run typecheck   # tsc --noEmit
npm run lint        # eslint
npm run format      # prettier --write
npm run build       # next build
```

- **No `any`.** No `@ts-ignore` without a one-line justification. No unused exports.
- Keep components small and composable. Extract logic into `src/lib`. No dead code.
- Pre-commit hooks run lint + format on staged files; CI re-checks lint/typecheck/build on PRs.

## Security & data

- **Never commit secrets.** All secrets live in `.env` (gitignored). Update `.env.example`
  (with placeholders) whenever you add a new env var.
- SCL data is isolated in the **`scl`** Postgres schema. **Never** read from or write to the
  `public` schema (that is a separate analytics database sharing the instance).
- Hash passwords with `bcryptjs`. Enforce auth + role checks on every gated route/action —
  do not rely on hiding UI. Gated capper actions also require a **verified email**.
- Validate and sanitize all external input. Rate-limit public mutation endpoints.

## Workflow

- `main` is the trunk. **Never push to `main`** — branch, then open a PR.
- Branch names: `feat/<slug>`, `fix/<slug>`, `chore/<slug>`.
- Reference the GitHub issue (`#N`). Phase 1 features and prompts live in the separate
  `SCL` planning workspace (`_prompts/`, `SCL_PHASE_1_COMMAND_CENTER.md`).
- Keep PRs focused and reviewable. Update docs/`.env.example` in the same PR as the code.

## When unsure

Read the actual files (especially `node_modules/next/dist/docs/` for Next 16 APIs and the
existing `src/components/ui/*` for component APIs) before guessing. Match the patterns
already in the repo.

## Cursor Cloud specific instructions

- **Dev server:** `npm run dev` (Next on port 3000). Quality scripts are in the Quality bar above
  and `package.json`.
- **Postgres:** local Ubuntu cluster — `sudo pg_ctlcluster 16 main start` if queries fail.
  Schema is `scl` only; use `npm run db:push` / `npm run db:seed` against local `.env`.
- **Home / leaderboard query soft-fail:** if surfaces show “Couldn't load…”, apply additive
  SQL from `docs/qa/SUPABASE_SQL_PATCHES.md` (especially `User.isTest` and
  `Play.closingOddsAmerican`) then restart `npm run dev` so schema-feature caches refresh.
- **Ghost populate (temporary):** `@ghost.scl.demo` accounts publish on public
  surfaces only when `SCL_ALLOW_GHOST_PUBLICATION=1` (opt-in). Seed production with
  `GHOST_SEED=1 GHOST_SEED_FORCE=1 npm run seed:ghosts` against the production
  `DATABASE_URL`. Set the env to `0` and wipe ghosts when the real roster is enough.
- **The paid odds cadence lives in `vercel.json`, not in a workflow.** Six runs a day refresh
  surface prices and warm the expanded MLB/NBA/WNBA/tennis boards for today's slate; see
  `docs/ODDS_API_SCHEDULE.md`. `.github/workflows/populate-odds.yml` keeps only a free daily
  `audit` job (`expanded=0&surface=0` reads the cache and spends nothing) plus manual runs.
  Both used to fire at `0 12` and `0 0` against the same endpoint, which billed every
  scheduled refresh twice.
- **A green populate is not a fresh board.** `ok` now requires that a run which asked for
  fresh prices actually reached the provider, and the response carries a `provider` block
  (`requestsRemaining`, `capacity`, `exhausted`, `staleSports`). Before that, a spent key
  produced five `stale_provider_failure` boards and a passing job for a full day.
- **Never pass an Odds API key as a workflow input.** Actions masks `secrets.*` and nothing
  else; the runner echoes each `run:` body with its expressions already expanded, so the
  `add-mask` step printed the key it was about to hide — into a log on a public repository.
  Temporary keys go in the `ODDS_API_KEY_TEMP` secret; a key with credit on it belongs in
  Vercel's `ODDS_API_KEYS` list, where the scheduled cadence picks it up with no dispatch.
- **Odds population is two steps, and they need different things.** Fetching needs Odds API
  credits (`/api/cron/odds-populate`, and `scripts/populate-odds-today.ts` for a local run;
  both read each event's market catalog first so they only pay for markets a covered book is
  pricing, and spend in the order MLB → NFL → NCAAF → NBA → NCAAB → WNBA → TENNIS → SOCCER with a reserve for the sports
  after each). Writing needs the production database (`scripts/write-odds-snapshots.ts`, zero
  credits, replays a slate from `data/odds-snapshots/`). Run the write half with the
  **Populate odds** workflow's `snapshot_file` input.
- **No CI runner can currently reach the SCL database, and that is why population goes through
  the signed production route.** The repository `DATABASE_URL` secret points at a **different
  Supabase project**, and the Vercel production `DATABASE_URL` is marked sensitive, so
  `vercel pull` writes an 11-character placeholder rather than the connection string. The
  `write-snapshots` job resolves both and fails loudly rather than writing somewhere wrong;
  making it work means fixing one of those two secrets first. Until then, surface refreshes go
  through `/api/cron/odds-populate` with `CRON_SECRET` (+ `x-scl-odds-key` for a temporary
  key), which runs inside Vercel where the real connection exists.
- **Never write a market to the odds cache that the deployed build cannot grade.** A market
  label the deployed `isDeferredProp` does not know falls through to the full-game resolver: a
  player prop gets settled against the game total, and a wrong W/L lands on a public verified
  record. Ship the code first, populate the expanded boards second.
- **Auth host gotcha:** `.env` sets `AUTH_URL=http://localhost:3000`. Browse and sign in via
  `http://localhost:3000`, not `http://127.0.0.1:3000`, or Auth.js cookies/session will not
  stick and login will look broken.
- **Seed logins (local only):** printed by `npm run db:seed`. These accounts are
  **local development only** — the seed refuses to run against production, and
  `ensure-owner-admin` disables any `@scl.local` account it finds there. One was
  found live and ACTIVE in production with the seed password still working; do
  not reintroduce them, and never document a working credential in this repo.
- **Pick entry:** board-verified logging needs `ODDS_API_KEY` in `.env`; without it the board
  rejects free-text event entry.
- **IA / structure notes:** see `docs/SCL_STRUCTURE_AUDIT.md` for the latest public + capper
  workspace structure audit and roadmap.
- **Home design-layer SoT:** page anatomy is `design/HOME_DESIGN_LAYER_SCHEMA.md` +
  `design/MOCKUP_FIDELITY_HOME_CONTRACT.md`. Hero Live board and Top Cappers share
  `RankBoardTable` (not `CompactCapperRow`). Ink + radial hero only — do not reintroduce
  WebP trophy plate or overlapping proof in the first viewport. Hero copy stays locked to
  `src/lib/hero-slides-lock.test.ts`; the current strings are the owner-approved sentence-case
  set (released 2026-12-25). Change them only on an explicit owner decision.
- **Browser zoom resilience:** Prefer `rem` / `minmax(0, …)` / `min-w-0` / `min-h-*` over
  rigid `px` floors, page-level `overflow-x-hidden`, and fixed row heights. Wide Rank tables
  may scroll _inside_ their shell; never clip the page shell so zoomed text falls off. Keep
  `html { font-size: 100% }` so rem tracks the user's zoom/default font.
- **Nav responsiveness:** Marketing header auth is a Suspense island — don't block public
  chrome on `auth()`. Prefer `Promise.all` for independent page queries; cache
  `getLeaderboardResult` / Discover / league-action / platform CLV (~60s). Profile lookup
  must target one handle (never scan the full board). Keep `loading.tsx` on marketing **and**
  `(capper)` / `(admin)` routes for instant click feedback. `getCurrentUser` /
  `getCurrentAccount` are `React.cache`'d — don't re-gate pages that the layout already
  gated; home streams via Suspense islands (hero first). No unused root `QueryProvider`.
