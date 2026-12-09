import { test } from "node:test";
import assert from "node:assert/strict";
import { analyticsToObservations, campaignIdFrom, rowDay, type LinkedInAnalyticsRow } from "./linkedin-ads.ts";

const dr = (day: string) => {
  const [year, month, d] = day.split("-").map(Number);
  return { start: { year, month, day: d } };
};

test("LinkedIn analytics become daily totals and a row per campaign", () => {
  const days = ["2026-11-01", "2026-11-02"];
  const totals: LinkedInAnalyticsRow[] = [
    { dateRange: dr("2026-11-01"), costInLocalCurrency: "12.50", impressions: 1000, clicks: 20, externalWebsiteConversions: 2 },
    { dateRange: dr("2026-10-30"), costInLocalCurrency: "99", impressions: 9 }, // outside the window
  ];
  const campaigns: LinkedInAnalyticsRow[] = [
    { dateRange: dr("2026-11-01"), pivotValues: ["urn:li:sponsoredCampaign:111"], costInLocalCurrency: "5", impressions: 400, clicks: 5, externalWebsiteConversions: 0 },
    { dateRange: dr("2026-11-01"), pivotValues: ["urn:li:sponsoredCampaign:222"], costInLocalCurrency: "7.50", impressions: 600, clicks: 15, externalWebsiteConversions: 2 },
  ];
  const obs = analyticsToObservations(totals, campaigns, days);
  const v = (k: string, d: string, dim = "") => obs.find((o) => o.metric_key === k && o.date === d && o.dimension === dim)?.value;
  assert.equal(v("linkedin_ads.spend", "2026-11-01"), 12.5);
  assert.equal(v("linkedin_ads.clicks", "2026-11-01"), 20);
  assert.equal(v("linkedin_ads.conversions", "2026-11-01"), 2);
  assert.equal(v("linkedin_ads.spend", "2026-11-02"), 0); // no spend still stores 0, not a gap
  assert.equal(v("linkedin_ads.impressions", "2026-11-01", "campaign:111"), 400);
  assert.equal(v("linkedin_ads.clicks", "2026-11-01", "campaign:222"), 15);
  assert.equal(v("linkedin_ads.conversions", "2026-11-01", "campaign:111"), undefined); // zero values aren't stored per campaign
  assert.equal(obs.some((o) => o.date === "2026-10-30"), false);
});

test("rowDay reads the dateRange start, zero-padded", () => {
  assert.equal(rowDay({ dateRange: dr("2026-08-05") }), "2026-08-05");
  assert.equal(rowDay({ dateRange: { start: { year: 2026, month: 12, day: 9 } } }), "2026-12-09");
  assert.equal(rowDay({}), null);
});

test("campaignIdFrom pulls the numeric id from the sponsoredCampaign URN", () => {
  assert.equal(campaignIdFrom(["urn:li:sponsoredCampaign:123456789"]), "123456789");
  assert.equal(campaignIdFrom(["urn:li:sponsoredAccount:513507399"]), null);
  assert.equal(campaignIdFrom(null), null);
});
