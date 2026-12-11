import "server-only";

export const env = {
  supabaseUrl: process.env.SUPABASE_URL ?? "",
  supabaseSecretKey: process.env.SUPABASE_SECRET_KEY ?? "",
  anthropicApiKey: process.env.ANTHROPIC_API_KEY ?? "",
  loopModel: process.env.LOOP_MODEL || "claude-opus-5",
  ingestSecret: process.env.INGEST_SECRET ?? "",
  cronSecret: process.env.CRON_SECRET ?? "",
  confluenceBaseUrl: process.env.CONFLUENCE_BASE_URL || "https://scrumcraft.atlassian.net",
  confluenceEmail: process.env.CONFLUENCE_EMAIL ?? "",
  confluenceApiToken: process.env.CONFLUENCE_API_TOKEN ?? "",
  // Same Atlassian site and account as Confluence unless set separately.
  jiraBaseUrl: process.env.JIRA_BASE_URL || process.env.CONFLUENCE_BASE_URL || "https://scrumcraft.atlassian.net",
  jiraEmail: process.env.JIRA_EMAIL || process.env.CONFLUENCE_EMAIL || "",
  jiraApiToken: process.env.JIRA_API_TOKEN || process.env.CONFLUENCE_API_TOKEN || "",
  // HubSpot private app (Legacy Apps), read-only scopes. Set in Vercel only.
  hubspotAccessToken: process.env.HUBSPOT_ACCESS_TOKEN ?? "",
  // Ticket Tailor API key (Box Office settings > API). Set in Vercel only.
  ticketTailorApiKey: process.env.TICKET_TAILOR_API_KEY ?? "",
  // LearnWorlds (ScrumCraft Academy) API client (Settings > Developers > API). Set in Vercel only.
  learnWorldsSchoolUrl: process.env.LEARNWORLDS_SCHOOL_URL ?? "", // e.g. https://scrumcraftacademy.com/admin/api
  learnWorldsClientId: process.env.LEARNWORLDS_CLIENT_ID ?? "",
  learnWorldsClientSecret: process.env.LEARNWORLDS_CLIENT_SECRET ?? "",
  // Meta Marketing API: system user token with ads_read, and the ad account id(s). Set in Vercel only.
  metaAdsAccessToken: process.env.META_ADS_ACCESS_TOKEN ?? "",
  metaAdAccountId: process.env.META_AD_ACCOUNT_ID ?? "",
  // LinkedIn Advertising API: access token with r_ads_reporting, and the ad account id(s). Set in Vercel only.
  linkedInAdsAccessToken: process.env.LINKEDIN_ADS_ACCESS_TOKEN ?? "",
  linkedInAdAccountId: process.env.LINKEDIN_AD_ACCOUNT_ID ?? "",
  // Google Ads API (SCM-175): OAuth client + refresh token, a developer token, and the customer id(s),
  // read-only reporting. loginCustomerId is the manager (MCC) account if the customer sits under one. Set in Vercel only.
  googleAdsDeveloperToken: process.env.GOOGLE_ADS_DEVELOPER_TOKEN ?? "",
  googleAdsClientId: process.env.GOOGLE_ADS_CLIENT_ID ?? "",
  googleAdsClientSecret: process.env.GOOGLE_ADS_CLIENT_SECRET ?? "",
  googleAdsRefreshToken: process.env.GOOGLE_ADS_REFRESH_TOKEN ?? "",
  googleAdsCustomerId: process.env.GOOGLE_ADS_CUSTOMER_ID ?? "",
  googleAdsLoginCustomerId: process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID ?? "",
};

export const isConfluenceConfigured = () => Boolean(env.confluenceEmail && env.confluenceApiToken);
export const isJiraConfigured = () => Boolean(env.jiraEmail && env.jiraApiToken);
export const isHubSpotConfigured = () => Boolean(env.hubspotAccessToken);
export const isTicketTailorConfigured = () => Boolean(env.ticketTailorApiKey);
export const isLearnWorldsConfigured = () => Boolean(env.learnWorldsSchoolUrl && env.learnWorldsClientId && env.learnWorldsClientSecret);
export const isMetaAdsConfigured = () => Boolean(env.metaAdsAccessToken && env.metaAdAccountId);
export const isLinkedInAdsConfigured = () => Boolean(env.linkedInAdsAccessToken && env.linkedInAdAccountId);
export const isGoogleAdsConfigured = () =>
  Boolean(env.googleAdsDeveloperToken && env.googleAdsClientId && env.googleAdsClientSecret && env.googleAdsRefreshToken && env.googleAdsCustomerId);

export const isSupabaseConfigured = () => Boolean(env.supabaseUrl && env.supabaseSecretKey);
export const isAnthropicConfigured = () => Boolean(env.anthropicApiKey);
