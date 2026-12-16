/**
 * Google Ads API (GAQL) campaign report → daily metric observations (SCM-175). Pure helpers, kept
 * dependency-free for `node --test`; the API calls live in google-ads-pull.ts.
 *
 * Counting rules:
 *   - spend is metrics.cost_micros / 1,000,000 (the account's own currency, AUD)
 *   - impressions, clicks and conversions are Google's own daily numbers
 * Rows come segmented by date and campaign (FROM campaign), so totals are summed per day and each
 * campaign is also stored as campaign:<id>, the numeric Google Ads campaign id.
 */
import type { Observation } from "./ga4.ts";

export interface GoogleAdsRow {
  segments?: { date?: string | null } | null;
  campaign?: { id?: string | number | null; name?: string | null } | null;
  metrics?: {
    costMicros?: string | number | null;
    impressions?: string | number | null;
    clicks?: string | number | null;
    conversions?: string | number | null;
  } | null;
}

const num = (v: string | number | null | undefined) => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

const FIELDS = {
  "google_ads.spend": (r: GoogleAdsRow) => num(r.metrics?.costMicros) / 1_000_000,
  "google_ads.impressions": (r: GoogleAdsRow) => num(r.metrics?.impressions),
  "google_ads.clicks": (r: GoogleAdsRow) => num(r.metrics?.clicks),
  "google_ads.conversions": (r: GoogleAdsRow) => num(r.metrics?.conversions),
};

/**
 * Totals for every day in `days`, zero-filled, plus a row per campaign where it has a value. The
 * rows are per campaign per day; totals are the sum across campaigns on each day.
 */
export function rowsToObservations(rows: GoogleAdsRow[], days: string[]): Observation[] {
  const inWindow = new Set(days);
  const out = new Map<string, Observation>();
  const add = (metric_key: string, date: string, dimension: string, value: number) => {
    const k = `${metric_key}\u0000${date}\u0000${dimension}`;
    const cur = out.get(k);
    if (cur) cur.value += value;
    else out.set(k, { metric_key, date, dimension, value });
  };
  for (const metric_key of Object.keys(FIELDS)) for (const day of days) add(metric_key, day, "", 0);
  for (const r of rows) {
    const day = r.segments?.date ?? null;
    if (!day || !inWindow.has(day)) continue;
    const id = r.campaign?.id != null ? String(r.campaign.id) : null;
    for (const [metric_key, read] of Object.entries(FIELDS)) {
      const value = read(r);
      add(metric_key, day, "", value);
      if (id && value) add(metric_key, day, `campaign:${id}`, value);
    }
  }
  return [...out.values()];
}
