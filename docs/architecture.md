# Architecture blueprint

How the ScrumCraft Marketing Loop is put together: where data comes from, where it
lives, and what the daily PDCA loop does with it. For the metric catalogue, loop rules
and ingestion detail, see [README.md](../README.md). This page is the map; the README is
the reference.

## Stack

Next.js 16 (App Router) · shadcn/ui · Tailwind 4 · Supabase (Postgres) · Anthropic (Claude) · Vercel.
Hosted on Vercel team `scrumcraft`, internal only, behind Vercel SSO.

## Data platform

Every source lands as rows in one `metric_observations` table. Pushed sources arrive
through Zapier at `/api/ingest/<source>`; pulled sources are fetched by the app itself at
the start of each loop run (and by "Pull now"); a daily Claude task feeds the organic
social and AI-visibility snapshots through the HubSpot connector. The compute layer, the
PDCA loop and the Next.js UI all read from the same store.

```mermaid
flowchart TB
  push["Pushed via Zapier<br/>GA4 (7 properties), Search Console, LinkedIn Ads"]
  pull["Pulled each run<br/>HubSpot, Meta Ads, Ticket Tailor, LearnWorlds"]
  task["Daily Claude task<br/>LinkedIn + Instagram organic, AEO visibility"]

  ingest["Ingestion<br/>/api/ingest and pull modules, store.ts upserts rows"]

  subgraph store["Supabase Postgres — RLS on, no policies, server-only secret key"]
    obs["metric_observations"]
    raw["raw_events"]
    metrics["metrics"]
    sources["sources"]
    runs["loop_runs"]
    findings["loop_findings"]
    experiments["experiments"]
    docs["strategy_docs"]
    profiles["deal_delivery_profiles"]
  end

  compute["Compute<br/>stats, breakdowns, derived metrics"]
  loop["PDCA loop<br/>(see loop run below)"]
  ui["Next.js UI<br/>dashboard, Vercel SSO"]

  push --> ingest
  pull --> ingest
  task --> ingest
  ingest --> store
  store --> compute
  store --> loop
  store --> ui
```

### Data model

```
sources ──< metrics ──< metric_observations >── raw_events
                 │
loop_runs ──< loop_findings ──> experiments
     └───────────────< experiments (created_by_run_id)
```

| Table | Purpose |
|---|---|
| `sources` | GA4, HubSpot, LinkedIn Ads, Meta Ads, Ticket Tailor, SEO: ingest method, last sync, last error |
| `metrics` | The catalogue: key, funnel stage, leading/lagging, unit, direction, aggregation, optional `formula` for derived metrics, target, north-star flag |
| `raw_events` | Every webhook payload kept as received (replay / debug) |
| `metric_observations` | One value per `(metric_key, date, dimension)`; `dimension = ''` is the total. Upserts make re-sends idempotent |
| `loop_runs` | Each PDCA run: trigger, status, data window, summary, model, token usage, input snapshot |
| `loop_findings` | Check / Act output: anomaly, trend, target gap, win, risk, experiment result, recommendation |
| `experiments` | The PDCA board: hypothesis, action, target metric, baseline, expected change, check date, status, result |
| `strategy_docs` | Confluence pages (marketing strategy, product strategies, brand guide) the loop reads as context |
| `deal_delivery_profiles` | Per-deal delivery shape for the duration-aware delivered-revenue spread |

Derived metrics (`paid.spend`, `paid.roas`, `marketing.revenue`, …) are **not stored**.
They are computed per window as a ratio of sums, which avoids averaging daily ratios.

### Security

Unlike Bid Hound, there are no open anon RLS policies. The anon key is public and bypasses
Vercel SSO, so this app enables RLS on every table with **no policies**. All reads and
writes happen server-side with the Supabase **secret** key via `db()` in
`src/lib/supabase/server.ts`. Nothing is `NEXT_PUBLIC_`.

## One PDCA loop run

A run is orchestrated by `src/lib/loop/run.ts`. Code does the measuring; Claude does the
reasoning; the team makes every adopt / abandon call on the board.

```mermaid
flowchart TB
  trig["Triggers<br/>Vercel Cron daily, or Run now (manual)"]
  check["Check — in code<br/>Pull sources, week-over-week stats, move due experiments to checking"]
  claude["Analyse — Claude<br/>Weekly aggregates only, reads strategy docs"]
  act["Act<br/>Recommend adopt / adapt / abandon — the team decides"]
  plan["Plan<br/>Propose experiments into free slots (WIP 3)"]
  do["Do — team<br/>Approve (creates Jira story), start → running"]

  trig --> check --> claude --> act --> plan --> do
  do -. "repeats next run" .-> trig
```

### Separation of trust

Stats are computed deterministically in `src/lib/metrics/stats.ts`. Claude
(`src/lib/loop/analyse.ts`) only ever receives weekly aggregates — never raw data — and the
exact snapshot it saw is stored on the `loop_runs` row for audit. The model proposes and
recommends; it never writes to the board directly. Deterministic rule findings (such as the
marketing-contacts tier alert, `src/lib/loop/alerts.ts`) are raised in code regardless of
whether Claude runs.

### Triggers

- **Daily:** Vercel Cron calls `GET /api/loop/cron` with `Authorization: Bearer $CRON_SECRET`
  at 21:30 UTC, after the morning GA4 ingest. Monday's run feeds the weekly review;
  Wednesday's feeds backlog refinement.
- **On demand:** the "Run loop now" button (server action `runLoopNow`).

A run first refreshes the pulled sources (HubSpot, Ticket Tailor, LearnWorlds, Meta Ads); a
failed pull is recorded on the source but never stops the loop.

### Experiments and Jira (two-way)

Each experiment links to one primary Jira item (`experiments.jira_key`). The board and Jira
stay in step both ways:

- Moving a card on the board transitions its Jira item **first**, so the two never disagree.
  Approving an unlinked experiment creates its Jira story in SCM.
- Moving the Jira item moves the card the next time the board loads or the loop runs.

Column mapping: Jira To Do (Backlog, Ready To Do) = **Plan**; anything that has left To Do
(Planning, In Progress) = **Do**; In Review = **Check**; Done = **Check** (build finished,
result now measured); Close = **Act** (abandoned). Act decisions never reopen or close a Jira
item already Done.

Experiment lifecycle: `proposed → approved → running → checking → adopted / adapted /
abandoned` (or `rejected`), with a WIP limit of 3 in each of Plan, Do and Check
(`WIP_LIMIT` in `src/lib/jira/status.ts`).

### North star

`marketing.revenue` — bookings + closed-won + Academy, target $1.2m a year / $100k a month —
is a derived metric computed per window, never stored. `hubspot.delivered_revenue` (SCM-326)
is the relative leading indicator: it spreads won and probability-weighted open deals across
the months each is delivered, using `deal_delivery_profiles`.

## Key modules

| Area | Files |
|---|---|
| Loop orchestration | `src/lib/loop/run.ts`, `analyse.ts`, `alerts.ts` |
| Triggers | `src/app/api/loop/cron/route.ts`, `src/app/actions.ts` (`runLoopNow`) |
| Metrics / compute | `src/lib/metrics/stats.ts`, `breakdowns.ts`, `formula.ts`, `delivered.ts`, `sites.ts` |
| Ingestion | `src/app/api/ingest/[source]/route.ts`, `src/lib/ingest/*` (push + pull) |
| Jira sync | `src/lib/jira/sync.ts`, `client.ts`, `status.ts` |
| Strategy context | `src/lib/strategy/confluence.ts` |
| Data access | `src/lib/supabase/server.ts` (`db()`, secret key) |
| UI | `src/app/page.tsx` (dashboard), `experiments/`, `metrics/`, `loop/[id]/` |
| Schema | `supabase/migrations/*.sql` |
