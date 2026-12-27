-- ADR-021 "Làm rõ" 27/12/2026 (#327): daily custom field scale check queue.
-- Queue definitions are deploy-time state. Runtime workers only verify these rows.
SELECT pgboss.create_queue('platform.custom_scale', '{"policy":"standard","retryLimit":5,"retryDelay":5,"retryBackoff":true,"retryDelayMax":600,"expireInSeconds":120,"deleteAfterSeconds":604800}'::jsonb);
