# Prospect Research Agent

Source of truth for the `prospect-researcher` subagent. This supersedes the earlier `prospect_research_agent_spec.md` draft (which was written without a live account and had a few wrong assumptions, corrected below).

## 1. What it does
A research-only agent. It finds people who recently started a specific kind of role at a specific kind of organisation, for example "CFOs who started at private hospital operators in Australia in the last 3 months." It returns a verified, evidence-backed list, a separate Needs review list, and a CSV.

It never messages anyone, never edits a CRM, and never retrieves personal emails or phone numbers.

## 2. What it is connected to
- Crustdata MCP server, endpoint https://mcp.crustdata.com/mcp, API version 2025-11-01. People, company, jobs, account and credit data.
- Built-in web search and web fetch, for the organisation classification and citable URLs.
- Filesystem, for the report and CSV under ./outputs/<run-id>/.

The files that make it run live in this repo:
- `.claude/agents/prospect-researcher.md`, the subagent (system prompt plus allowed tools).
- `.claude/commands/prospect.md`, the `/prospect` slash command.
- this spec, as the source of truth.

## 3. Corrections to the original draft (verified 16 Dec 2026 against the live account)
- Connecting is OAuth, not an API key in a file. In Claude Code, `claude mcp add --transport http crustdata https://mcp.crustdata.com/mcp`, then `/mcp` and sign in. A bearer API key is only for headless or programmatic runs.
- Tool naming is mixed, not "v2 everywhere". Account and credit tools have no suffix (`crustdata_credits_check`, `crustdata_credit_costs`, `crustdata_account_endpoints_v2`). `crustdata_credits_check_v2` is a retired stub. Search, enrich and autocomplete do use `_v2`. The agent confirms names against the live list at runtime.
- The full plan is enabled on this account (Person, Company, Jobs, Social, Web). Nothing the agent needs is locked off.

## 4. Pricing reality (credits, charged only when a call returns results)
- Autocomplete (person, company): free.
- Company identify: 0.
- Person search: 0.03 per page, plus 0.1 with the experience filter.
- Company search: 0.03 per page, plus about 0.2 per premium filter (headcount, roles, funding, hiring).
- Person enrich: 1 base, plus 0.1 for experience, so about 1.1 per verified profile. This is the main cost of a run.
- Web search or web enrich live: 1 each.
- Rough sizing: a 25-credit run verifies about 20 profiles.
- Monitoring watch, person discovery at 30-day freshness: 0.5 credits per delivered notification. Fresher watches cost far more (up to 150).

## 5. Inputs, defaults, workflow, output, guardrails
These are held verbatim in `.claude/agents/prospect-researcher.md`. Keep that file and this spec in step. In short: interpret the request and resolve absolute dates; inspect tools; check the account; resolve values with free autocomplete; search and paginate to a limit; deduplicate by profile URL; verify each candidate against a single current employment record; report a verified table, a Needs review table, a CSV and a limitations note. Guardrails: never fabricate, no outreach, no CRM writes, no personal contact fields, no un-approved watches, cite every classification.

## 6. Current blocker
Credit balance is 0 in both wallets. The connection works and all build steps are free, but no search or enrich will run until the account is topped up. First real run should be small, about 10 results, checked by hand against the LinkedIn profiles before the agent is trusted.

## 7. How this feeds the Marketing Loop
A senior hire starting at an ICP-fit organisation is a buyer-intent signal. This agent is the discovery stage of the upstream pipeline. It stays research-only. Turning its output into a loop feed is a separate, reviewed stage, never automatic:

1. Discovery (this agent). Verified new-hire list, filtered to ICP-fit companies (HubSpot company list 498, Remarkable Talent ICP).
2. Review. A human approves which prospects to action.
3. Handoff (separate step). Create or enrich the approved companies and contacts in HubSpot for the demand arm to work (SCM-478 signals shortlist, SCM-479 brief and outreach draft). This is the only step that writes to the CRM, and it is out of this agent's scope.

Optional later: a cheap 30-day discovery watch (0.5 credits per notification) for ongoing new-hire alerts at target organisations. Set up only with explicit approval, since it spends credits.

## 8. Running it
`/prospect <criteria>`, for example `/prospect CFOs at private hospital operators in Australia, started last 3 months, max 50, budget 20 credits`. Output goes to `./outputs/<timestamp>/`.

Headless or scheduled runs: `claude -p "/prospect <criteria>" --output-format json`, with the Crustdata and web tools allowlisted in `.claude/settings.json` so the run does not stop to ask. The outputs folder is git-ignored because it holds real people's names and profile URLs.

## 9. First test query (Morgan Momentum)

The standard first test, anchored to the Morgan Momentum persona (Confluence page 532676610). A leader who just started a Morgan role is Morgan's strongest buying trigger, so this run doubles as a live ICP signal, not just a smoke test.

Run it once Crustdata has credits:

```
/prospect Head of Technology, VP of Delivery, Director of Engineering or PMO Leader who started in the last 3 months, at Australian organisations with 200+ staff in Financial Services, Telecommunications, Technology, Government or Professional Services. Max 10, budget 20 credits.
```

Resolved Crustdata filter values (validated free on 16 Dec 2026, so they exist in the index):

- `basic_profile.location.country` = `Australia`
- `experience.employment_details.current.title` in `Head of Technology`, `VP of Delivery`, `Director of Engineering` (plus close variants and `PMO Leader` / `Transformation Director`, resolved at run)
- `experience.employment_details.current.seniority_level` in `Director`, `Vice President`, `CXO` (CXO also catches the new CIO, CPO or COO form of the trigger)
- `experience.employment_details.current.start_date` => today minus 3 months
- company industries in `Financial Services`, `Telecommunications`, `Media and Telecommunications`, `Government Administration`, `Professional Services`, `Information Technology`
- company headcount >= 200

Cost: about 12 to 15 credits for 10 verified people. Budget 20 for headroom.

Validation after the run: open 3 or 4 of the LinkedIn profiles and confirm the title, employer and start date all come from the same current record; confirm any month-only dates straddling the window went to Needs review; confirm each organisation classification has a cited URL.

Note on sectors: Morgan lists five. The Remarkable Talent ICP adds Utilities and Resources, so six. This test uses Morgan's five. Add Utilities to widen the net.
