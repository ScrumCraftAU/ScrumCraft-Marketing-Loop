import "server-only";
import { env, isGoogleAdsConfigured } from "@/lib/env";
import { lastDays } from "./days";
import { rowsToObservations, type GoogleAdsRow } from "./google-ads";
import { defaultDayCount, recordPullError, storePull } from "./store";

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const API = "https://googleads.googleapis.com";
// Google Ads versions its API and sunsets old ones a few times a year. Bump this when a version
// retires — https://developers.google.com/google-ads/api/docs/release-notes (a retired version 404s).
const VERSION = "v18";
const FIRST_PULL_DAYS = 365; // ad history is short, so the first pull backfills a year

/** Exchange the long-lived refresh token for a short-lived access token. */
async function accessToken(): Promise<string> {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: env.googleAdsClientId,
      client_secret: env.googleAdsClientSecret,
      refresh_token: env.googleAdsRefreshToken,
      grant_type: "refresh_token",
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  const body = (await res.json().catch(() => null)) as { access_token?: string; error?: string; error_description?: string } | null;
  if (!res.ok || !body?.access_token) {
    throw new Error(`Google OAuth ${res.status}: ${(body?.error_description ?? body?.error ?? "no access_token").slice(0, 300)}`);
  }
  return body.access_token;
}

/**
 * One campaign report (all rows) for an inclusive day range on one customer account. The access
 * token and developer token go in headers, so they never appear in a URL or an error.
 */
async function report(token: string, customer: string, since: string, until: string): Promise<GoogleAdsRow[]> {
  const query =
    "SELECT segments.date, campaign.id, campaign.name, metrics.cost_micros, metrics.impressions, " +
    `metrics.clicks, metrics.conversions FROM campaign WHERE segments.date BETWEEN '${since}' AND '${until}'`;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    "developer-token": env.googleAdsDeveloperToken,
    "Content-Type": "application/json",
  };
  if (env.googleAdsLoginCustomerId) headers["login-customer-id"] = env.googleAdsLoginCustomerId.replace(/-/g, "");
  const res = await fetch(`${API}/${VERSION}/customers/${customer}/googleAds:searchStream`, {
    method: "POST",
    headers,
    body: JSON.stringify({ query }),
    cache: "no-store",
    signal: AbortSignal.timeout(30_000),
  });
  const body = (await res.json().catch(() => null)) as unknown;
  if (!res.ok) {
    const first = Array.isArray(body) ? body[0] : body;
    const msg = (first as { error?: { message?: string } } | null)?.error?.message ?? JSON.stringify(body ?? "no data returned");
    throw new Error(`Google Ads ${res.status} on ${customer}: ${String(msg).slice(0, 300)}`);
  }
  // searchStream returns an array of chunks, each { results: [...] }.
  const chunks = (Array.isArray(body) ? body : [body]) as { results?: GoogleAdsRow[] }[];
  return chunks.flatMap((c) => c?.results ?? []);
}

/**
 * Pulls Google Ads campaign analytics for the last `dayCount` Adelaide days (to yesterday) and stores
 * daily spend, impressions, clicks and conversions, overall and per campaign. Google reports in the
 * account's own time zone (Adelaide), matching the other feeds. GOOGLE_ADS_CUSTOMER_ID may list several
 * accounts, comma-separated; dashes in ids are ignored.
 */
export async function pullGoogleAds(dayCount?: number): Promise<{ ok: boolean; stored: number; days: number; warnings: string[]; error?: string }> {
  if (!isGoogleAdsConfigured()) return { ok: false, stored: 0, days: 0, warnings: [], error: "GOOGLE_ADS_* env is not fully set" };
  const days = lastDays(dayCount ?? ((await defaultDayCount("google_ads")) === 14 ? 14 : FIRST_PULL_DAYS));
  const since = days[0];
  const until = days[days.length - 1]; // Google Ads BETWEEN is inclusive on both ends
  const warnings: string[] = [];
  const raw: Record<string, unknown> = { days: [since, until] };

  try {
    const customers = env.googleAdsCustomerId
      .split(",")
      .map((c) => c.trim().replace(/-/g, ""))
      .filter(Boolean);
    const token = await accessToken();
    const rows: GoogleAdsRow[] = [];
    for (const customer of customers) rows.push(...(await report(token, customer, since, until)));
    raw.customers = customers.length;
    raw.rows = rows.length;
    raw.spend = rows.reduce((sum, r) => sum + Number(r.metrics?.costMicros ?? 0) / 1_000_000, 0);
    const stored = await storePull("google_ads", rowsToObservations(rows, days), raw, warnings);
    return { ok: true, stored, days: days.length, warnings };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    await recordPullError("google_ads", raw, warnings, error);
    return { ok: false, stored: 0, days: days.length, warnings, error };
  }
}
