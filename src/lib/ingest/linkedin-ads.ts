/**
 * LinkedIn Advertising API analytics → daily metric observations (SCM-172). Pure helpers, kept
 * dependency-free for `node --test`; the API calls live in linkedin-ads-pull.ts.
 *
 * Counting rules:
 *   - spend is costInLocalCurrency (the account's own currency, AUD), impressions and clicks are
 *     LinkedIn's own daily numbers
 *   - conversions are externalWebsiteConversions, the total conversions LinkedIn attributes to the
 *     ads (the Enquiry conversion set up in SCM-171)
 * The campaign breakdown is stored as campaign:<id>, the numeric id from the sponsoredCampaign URN.
 * Names need the r_ads scope (we have r_ads_reporting only), so the id is stored; a later migration
 * can map ids to names once that scope is granted.
 */
import type { Observation } from "./ga4.ts";

export interface LinkedInAnalyticsRow {
  dateRange?: { start?: { year?: number; month?: number; day?: number } } | null;
  impressions?: number | string | null;
  clicks?: number | string | null;
  costInLocalCurrency?: string | number | null;
  externalWebsiteConversions?: number | string | null;
  /** e.g. ["urn:li:sponsoredCampaign:123456789"] on a CAMPAIGN-pivoted row. */
  pivotValues?: string[] | null;
}

const num = (v: string | number | null | undefined) => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

/** The day a row covers (DAILY granularity), yyyy-mm-dd, from its dateRange start; null if absent. */
export function rowDay(r: LinkedInAnalyticsRow): string | null {
  const s = r.dateRange?.start;
  if (!s || s.year == null || s.month == null || s.day == null) return null;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${s.year}-${pad(s.month)}-${pad(s.day)}`;
}

/** Numeric campaign id from a row's pivot values, e.g. "urn:li:sponsoredCampaign:123" → "123". */
export function campaignIdFrom(pivotValues: LinkedInAnalyticsRow["pivotValues"]): string | null {
  for (const v of pivotValues ?? []) {
    const m = /urn:li:sponsoredCampaign:(\d+)/.exec(v);
    if (m) return m[1];
  }
  return null;
}

const FIELDS = {
  "linkedin_ads.spend": (r: LinkedInAnalyticsRow) => num(r.costInLocalCurrency),
  "linkedin_ads.impressions": (r: LinkedInAnalyticsRow) => num(r.impressions),
  "linkedin_ads.clicks": (r: LinkedInAnalyticsRow) => num(r.clicks),
  "linkedin_ads.conversions": (r: LinkedInAnalyticsRow) => num(r.externalWebsiteConversions),
};

/** Totals for every day in `days`, zero-filled, plus a row per campaign where it has a value. */
export function analyticsToObservations(rows: LinkedInAnalyticsRow[], campaignRows: LinkedInAnalyticsRow[], days: string[]): Observation[] {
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
    const day = rowDay(r);
    if (!day || !inWindow.has(day)) continue;
    for (const [metric_key, read] of Object.entries(FIELDS)) add(metric_key, day, "", read(r));
  }
  for (const r of campaignRows) {
    const day = rowDay(r);
    const id = campaignIdFrom(r.pivotValues);
    if (!day || !inWindow.has(day) || !id) continue;
    for (const [metric_key, read] of Object.entries(FIELDS)) {
      const value = read(r);
      if (value) add(metric_key, day, `campaign:${id}`, value);
    }
  }
  return [...out.values()];
}
