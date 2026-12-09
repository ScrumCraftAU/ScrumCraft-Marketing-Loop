import "server-only";
import { env, isLinkedInAdsConfigured } from "@/lib/env";
import { lastDays } from "./days";
import { analyticsToObservations, type LinkedInAnalyticsRow } from "./linkedin-ads";
import { defaultDayCount, recordPullError, storePull } from "./store";

const API = "https://api.linkedin.com/rest/adAnalytics";
// LinkedIn versions the Marketing API by month (YYYYMM). Bump this when a version sunsets — see
// https://learn.microsoft.com/linkedin/marketing/versioning (an omitted/retired version 400s/426s).
const VERSION = "202608";
const MAX_PAGES = 50; // paged by start/count; a year of ~10 campaigns a day is well under this
const FIRST_PULL_DAYS = 365; // ad history is short (from Aug 2026), so the first pull backfills a year
const COUNT = 1000; // rows per page
const FIELDS = "dateRange,pivotValues,impressions,clicks,costInLocalCurrency,externalWebsiteConversions";

/** (year:Y,month:M,day:D) for the Rest.li dateRange, months/days unpadded as LinkedIn expects. */
const datePart = (day: string) => {
  const [y, m, d] = day.split("-").map(Number);
  return `(year:${y},month:${m},day:${d})`;
};

/**
 * One analytics report (all pages) for a pivot over an inclusive day range on one account.
 * The token goes in a header, so it never appears in a URL or an error.
 */
async function analytics(account: string, since: string, until: string, pivot: "ACCOUNT" | "CAMPAIGN") {
  const accountUrn = `urn:li:sponsoredAccount:${account}`;
  const rows: LinkedInAnalyticsRow[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const qs =
      `q=analytics&pivot=${pivot}&timeGranularity=DAILY` +
      `&dateRange=(start:${datePart(since)},end:${datePart(until)})` +
      `&accounts=List(${encodeURIComponent(accountUrn)})` +
      `&fields=${FIELDS}&start=${page * COUNT}&count=${COUNT}`;
    const res = await fetch(`${API}?${qs}`, {
      headers: {
        Authorization: `Bearer ${env.linkedInAdsAccessToken}`,
        "LinkedIn-Version": VERSION,
        "X-Restli-Protocol-Version": "2.0.0",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(30_000),
    });
    const body = (await res.json().catch(() => null)) as
      | { elements?: LinkedInAnalyticsRow[]; message?: string; serviceErrorCode?: number }
      | null;
    if (!res.ok || !body?.elements) {
      throw new Error(`LinkedIn ${res.status} on ${account} (${pivot}): ${body?.message?.slice(0, 300) ?? "no data returned"}`);
    }
    rows.push(...body.elements);
    if (body.elements.length < COUNT) return rows;
  }
  throw new Error(`LinkedIn: stopped after ${MAX_PAGES} pages of analytics on ${account}`);
}

/**
 * Pulls LinkedIn ad analytics for the last `dayCount` Adelaide days (to yesterday) and stores daily
 * spend, impressions, clicks and conversions, overall and per campaign. LinkedIn reports in the ad
 * account's own time zone (Adelaide), matching the other feeds. LINKEDIN_AD_ACCOUNT_ID may list
 * several accounts, separated by commas.
 */
export async function pullLinkedInAds(dayCount?: number): Promise<{ ok: boolean; stored: number; days: number; warnings: string[]; error?: string }> {
  if (!isLinkedInAdsConfigured()) return { ok: false, stored: 0, days: 0, warnings: [], error: "LINKEDIN_ADS_ACCESS_TOKEN or LINKEDIN_AD_ACCOUNT_ID is not set" };
  const days = lastDays(dayCount ?? ((await defaultDayCount("linkedin_ads")) === 14 ? 14 : FIRST_PULL_DAYS));
  const since = days[0];
  const until = days[days.length - 1]; // LinkedIn's dateRange end is inclusive, unlike Meta's
  const warnings: string[] = [];
  const raw: Record<string, unknown> = { days: [since, until] };

  try {
    const accounts = env.linkedInAdAccountId
      .split(",")
      .map((a) => a.trim())
      .filter(Boolean)
      .map((a) => a.replace(/^urn:li:sponsoredAccount:/, ""));
    const totals: LinkedInAnalyticsRow[] = [];
    const campaigns: LinkedInAnalyticsRow[] = [];
    for (const account of accounts) {
      totals.push(...(await analytics(account, since, until, "ACCOUNT")));
      campaigns.push(...(await analytics(account, since, until, "CAMPAIGN")));
    }
    raw.accounts = accounts.length;
    raw.rows = { totals: totals.length, campaigns: campaigns.length };
    raw.spend = totals.reduce((sum, r) => sum + Number(r.costInLocalCurrency ?? 0), 0);
    const stored = await storePull("linkedin_ads", analyticsToObservations(totals, campaigns, days), raw, warnings);
    return { ok: true, stored, days: days.length, warnings };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    await recordPullError("linkedin_ads", raw, warnings, error);
    return { ok: false, stored: 0, days: days.length, warnings, error };
  }
}
