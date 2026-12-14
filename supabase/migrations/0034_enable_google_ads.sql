-- Enable the Google Ads source now that the feed is connected (SCM-175).
-- It was seeded disabled in 0033 while the feed waited on Google Ads API access.
-- This records the live flip so a rebuild from migrations keeps the source on.
update sources set enabled = true where id = 'google_ads';
