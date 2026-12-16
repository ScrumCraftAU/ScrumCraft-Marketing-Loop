"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/supabase/server";
import { isConfluenceConfigured, isGoogleAdsConfigured, isHubSpotConfigured, isJiraConfigured, isLearnWorldsConfigured, isLinkedInAdsConfigured, isMetaAdsConfigured, isSupabaseConfigured, isTicketTailorConfigured } from "@/lib/env";
import { BACKFILL_DAYS, pullHubSpot } from "@/lib/ingest/hubspot-pull";
import { pullTicketTailor } from "@/lib/ingest/ticket-tailor-pull";
import { pullLearnWorlds } from "@/lib/ingest/learnworlds-pull";
import { pullMetaAds } from "@/lib/ingest/meta-ads-pull";
import { pullLinkedInAds } from "@/lib/ingest/linkedin-ads-pull";
import { pullGoogleAds } from "@/lib/ingest/google-ads-pull";
import { runLoop } from "@/lib/loop/run";
import { refreshStrategyDocs } from "@/lib/strategy/confluence";
import { createExperimentStory, transitionTo } from "@/lib/jira/client";
import { WIP_LIMIT, columnOf, isActDecision, jiraTargetsFor } from "@/lib/jira/status";
import type { Experiment, ExperimentStatus } from "@/lib/types";

export async function runLoopNow() {
  if (!isSupabaseConfigured()) return { ok: false as const, error: "Supabase is not configured yet" };
  const result = await runLoop({ trigger: "manual", triggeredBy: "dashboard" });
  revalidatePath("/", "layout");
  return result;
}

export async function refreshStrategyDocsNow() {
  if (!isSupabaseConfigured()) return { ok: false as const, error: "Supabase is not configured yet" };
  if (!isConfluenceConfigured()) {
    return { ok: false as const, error: "Add CONFLUENCE_EMAIL and CONFLUENCE_API_TOKEN to the Vercel project first" };
  }
  try {
    const result = await refreshStrategyDocs();
    revalidatePath("/metrics");
    return { ok: true as const, ...result };
  } catch (err) {
    return { ok: false as const, error: err instanceof Error ? err.message : String(err) };
  }
}

/** Sources pulled by the app itself (not pushed by Zapier), with their "Pull now" handler. */
const PULLS = {
  hubspot: { configured: isHubSpotConfigured, envVar: "HUBSPOT_ACCESS_TOKEN", pull: () => pullHubSpot() },
  ticket_tailor: { configured: isTicketTailorConfigured, envVar: "TICKET_TAILOR_API_KEY", pull: () => pullTicketTailor() },
  learnworlds: { configured: isLearnWorldsConfigured, envVar: "LEARNWORLDS_SCHOOL_URL, LEARNWORLDS_CLIENT_ID and LEARNWORLDS_CLIENT_SECRET", pull: () => pullLearnWorlds() },
  meta_ads: { configured: isMetaAdsConfigured, envVar: "META_ADS_ACCESS_TOKEN and META_AD_ACCOUNT_ID", pull: () => pullMetaAds() },
  linkedin_ads: { configured: isLinkedInAdsConfigured, envVar: "LINKEDIN_ADS_ACCESS_TOKEN and LINKEDIN_AD_ACCOUNT_ID", pull: () => pullLinkedInAds() },
  google_ads: { configured: isGoogleAdsConfigured, envVar: "GOOGLE_ADS_DEVELOPER_TOKEN, GOOGLE_ADS_CLIENT_ID, GOOGLE_ADS_CLIENT_SECRET, GOOGLE_ADS_REFRESH_TOKEN and GOOGLE_ADS_CUSTOMER_ID", pull: () => pullGoogleAds() },
} as const;
export type PulledSource = keyof typeof PULLS;

/** One-off year-long HubSpot backfill (daily pulls refresh only the last 14 days). */
export async function backfillHubSpot() {
  if (!isSupabaseConfigured()) return { ok: false as const, error: "Supabase is not configured yet" };
  if (!isHubSpotConfigured()) return { ok: false as const, error: "Add HUBSPOT_ACCESS_TOKEN to the Vercel project first" };
  const res = await pullHubSpot(BACKFILL_DAYS);
  revalidatePath("/", "layout");
  return res.ok
    ? { ok: true as const, stored: res.stored, days: res.days, warnings: res.warnings }
    : { ok: false as const, error: res.error ?? "Backfill failed" };
}

export async function pullSourceNow(source: PulledSource) {
  if (!isSupabaseConfigured()) return { ok: false as const, error: "Supabase is not configured yet" };
  const p = PULLS[z.enum(["hubspot", "ticket_tailor", "learnworlds", "meta_ads", "linkedin_ads", "google_ads"]).parse(source)];
  if (!p.configured()) return { ok: false as const, error: `Add ${p.envVar} to the Vercel project first` };
  const res = await p.pull();
  revalidatePath("/", "layout");
  return res.ok
    ? { ok: true as const, stored: res.stored, days: res.days, warnings: res.warnings }
    : { ok: false as const, error: res.error ?? "Pull failed" };
}

const Status = z.enum(["proposed", "approved", "running", "checking", "adopted", "adapted", "abandoned", "rejected", "done"]);

/**
 * Board → Jira: moving an experiment transitions its Jira item first (so the two never
 * disagree), and approving an unlinked experiment creates its Jira story. Do and Check
 * are capped at WIP_LIMIT; Jira moves can still overfill a column, which the board flags.
 */
export async function setExperimentStatus(id: string, status: ExperimentStatus) {
  const next = Status.parse(status);
  const expId = z.uuid().parse(id);
  const { data: row, error: readErr } = await db().from("experiments").select("*").eq("id", expId).single();
  if (readErr) return { ok: false as const, error: readErr.message };
  const exp = row as Experiment;

  const target = columnOf(next);
  if ((target === "do" || target === "check") && columnOf(exp.status) !== target) {
    const { data: inCol } = await db().from("experiments").select("status").in("status", target === "do" ? ["running"] : ["checking"]);
    if ((inCol?.length ?? 0) >= WIP_LIMIT) {
      return { ok: false as const, error: `${target === "do" ? "Do" : "Check"} is at its limit of ${WIP_LIMIT}. Finish one first.` };
    }
  }

  const patch: Record<string, unknown> = { status: next };
  if (next === "running" && !exp.start_date) patch.start_date = new Date().toISOString().slice(0, 10);

  if (isJiraConfigured()) {
    try {
      if (exp.jira_key) {
        const landed = await transitionTo(exp.jira_key, jiraTargetsFor(next), { leaveIfDone: isActDecision(next) });
        if (landed) patch.jira_status = landed;
      } else if (next === "approved") {
        const h = await headers();
        const boardUrl = `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}/experiments`;
        patch.jira_key = await createExperimentStory(exp, boardUrl);
        patch.jira_status = "Backlog";
      }
      patch.jira_synced_at = new Date().toISOString();
    } catch (err) {
      return { ok: false as const, error: `Jira: ${err instanceof Error ? err.message : String(err)}` };
    }
  }

  const { error } = await db().from("experiments").update(patch).eq("id", expId);
  if (error) return { ok: false as const, error: error.message };
  revalidatePath("/experiments");
  return { ok: true as const };
}
