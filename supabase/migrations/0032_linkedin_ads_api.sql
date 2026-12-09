-- LinkedIn ads now come from the LinkedIn Advertising API, pulled by the Loop (SCM-172, 9 Dec 2026),
-- not a Zapier push. Read-only reporting scope r_ads_reporting on the ScrumCraft ad account.
-- Conversions are LinkedIn's externalWebsiteConversions (the Enquiry conversion from SCM-171).
-- Spend, impressions, clicks and leads (lead-gen forms) already existed; this adds conversions and
-- the two derived metrics, CTR and cost per conversion. All four pulled metrics are also by campaign.

update public.sources set ingest_method = 'api_pull' where id = 'linkedin_ads';

insert into public.metrics
  (key, name, description, source_id, funnel_stage, indicator, unit, direction, aggregation, formula, is_north_star, sort_order, active, target_value, target_period) values
  ('linkedin_ads.conversions',         'LinkedIn conversions',         'Website conversions LinkedIn reports (externalWebsiteConversions), the Enquiry conversion from SCM-171 (also by campaign)', 'linkedin_ads', 'conversion', 'leading', 'count',   'up_good',   'sum', null, false, 34, true, null, null),
  ('linkedin_ads.ctr',                 'LinkedIn CTR',                 'LinkedIn clicks / impressions',                                                                                             'linkedin_ads', 'engagement', 'leading', 'percent', 'up_good',   'avg', 'linkedin_ads.clicks / linkedin_ads.impressions', false, 26, true, null, null),
  ('linkedin_ads.cost_per_conversion', 'LinkedIn cost per conversion', 'LinkedIn spend / LinkedIn conversions',                                                                                     'linkedin_ads', 'revenue',    'lagging', 'aud',     'down_good', 'avg', 'linkedin_ads.spend / linkedin_ads.conversions', false, 48, true, null, null);
