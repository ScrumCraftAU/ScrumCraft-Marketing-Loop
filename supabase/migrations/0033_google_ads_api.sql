-- Google Ads come from the Google Ads API (GAQL), pulled by the Loop (SCM-175). An OAuth client with a
-- refresh token, a developer token, and read-only reporting on the ScrumCraft Google Ads account. Spend
-- is metrics.cost_micros / 1e6 (AUD); conversions are Google's own. All four pulled metrics are also by
-- campaign (campaign:<id>), and CTR and cost per conversion are derived. Built ahead of access so the
-- March campaign plugs straight in; the feed stays idle until the GOOGLE_ADS_* env is set in Vercel.

insert into public.sources (id, name, ingest_method) values
  ('google_ads', 'Google Ads', 'api_pull');

insert into public.metrics
  (key, name, description, source_id, funnel_stage, indicator, unit, direction, aggregation, formula, is_north_star, sort_order, active, target_value, target_period) values
  ('google_ads.impressions',         'Google Ads impressions',         'Google Search ad impressions per day (also by campaign)',                'google_ads', 'awareness',  'leading', 'count',   'up_good',   'sum', null, false, 15, true, null, null),
  ('google_ads.clicks',              'Google Ads clicks',              'Google Search ad clicks per day (also by campaign)',                     'google_ads', 'engagement', 'leading', 'count',   'up_good',   'sum', null, false, 24, true, null, null),
  ('google_ads.ctr',                 'Google Ads CTR',                 'Google Ads clicks / impressions',                                        'google_ads', 'engagement', 'leading', 'percent', 'up_good',   'avg', 'google_ads.clicks / google_ads.impressions', false, 27, true, null, null),
  ('google_ads.conversions',         'Google Ads conversions',         'Conversions Google reports per day (also by campaign)',                   'google_ads', 'conversion', 'leading', 'count',   'up_good',   'sum', null, false, 35, true, null, null),
  ('google_ads.spend',               'Google Ads spend',               'Google Ads cost, metrics.cost_micros / 1e6, AUD (also by campaign)',      'google_ads', 'revenue',    'lagging', 'aud',     'down_good', 'sum', null, false, 46, true, null, null),
  ('google_ads.cost_per_conversion', 'Google Ads cost per conversion', 'Google Ads spend / Google Ads conversions',                              'google_ads', 'revenue',    'lagging', 'aud',     'down_good', 'avg', 'google_ads.spend / google_ads.conversions', false, 49, true, null, null);
