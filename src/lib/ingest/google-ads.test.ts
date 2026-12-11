import { test } from "node:test";
import assert from "node:assert/strict";
import { rowsToObservations, type GoogleAdsRow } from "./google-ads.ts";

test("Google Ads rows become daily totals and a row per campaign", () => {
  const days = ["2026-12-10", "2026-12-11"];
  const rows: GoogleAdsRow[] = [
    { segments: { date: "2026-12-10" }, campaign: { id: "111", name: "rsm-rpo-yearend-2026" }, metrics: { costMicros: "9000000", impressions: "319", clicks: "4", conversions: 1 } },
    { segments: { date: "2026-12-10" }, campaign: { id: "222" }, metrics: { costMicros: "2000000", impressions: "81", clicks: "1", conversions: 0 } },
    { segments: { date: "2026-12-05" }, campaign: { id: "111" }, metrics: { costMicros: "5000000", impressions: "10" } }, // outside the window
  ];
  const obs = rowsToObservations(rows, days);
  const v = (k: string, d: string, dim = "") => obs.find((o) => o.metric_key === k && o.date === d && o.dimension === dim)?.value;
  // totals are summed across campaigns on the day
  assert.equal(v("google_ads.spend", "2026-12-10"), 11); // (9,000,000 + 2,000,000) micros -> dollars
  assert.equal(v("google_ads.impressions", "2026-12-10"), 400);
  assert.equal(v("google_ads.clicks", "2026-12-10"), 5);
  assert.equal(v("google_ads.conversions", "2026-12-10"), 1);
  // a day with no rows still stores 0, not a gap
  assert.equal(v("google_ads.spend", "2026-12-11"), 0);
  // per campaign
  assert.equal(v("google_ads.spend", "2026-12-10", "campaign:111"), 9);
  assert.equal(v("google_ads.impressions", "2026-12-10", "campaign:222"), 81);
  assert.equal(v("google_ads.conversions", "2026-12-10", "campaign:222"), undefined); // zero values aren't stored per campaign
  // outside the window is dropped
  assert.equal(obs.some((o) => o.date === "2026-12-05"), false);
});

test("cost_micros converts to currency and non-numeric reads zero", () => {
  const obs = rowsToObservations(
    [{ segments: { date: "2026-12-10" }, campaign: { id: "9" }, metrics: { costMicros: "2500000", clicks: null } }],
    ["2026-12-10"],
  );
  const v = (k: string, dim = "") => obs.find((o) => o.metric_key === k && o.date === "2026-12-10" && o.dimension === dim)?.value;
  assert.equal(v("google_ads.spend"), 2.5);
  assert.equal(v("google_ads.clicks"), 0);
});
