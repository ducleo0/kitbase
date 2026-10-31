-- Queue definitions are deploy-time state. Runtime workers only verify these rows.
SELECT pgboss.create_queue('dlq.internal', '{"policy":"standard","retryLimit":0,"expireInSeconds":120,"deleteAfterSeconds":2592000}'::jsonb);
SELECT pgboss.create_queue('dlq.external', '{"policy":"standard","retryLimit":0,"expireInSeconds":120,"deleteAfterSeconds":2592000}'::jsonb);
SELECT pgboss.create_queue('internal', '{"policy":"standard","retryLimit":5,"retryDelay":5,"retryBackoff":true,"retryDelayMax":600,"expireInSeconds":120,"deleteAfterSeconds":604800,"deadLetter":"dlq.internal"}'::jsonb);
SELECT pgboss.create_queue('external', '{"policy":"standard","retryLimit":10,"retryDelay":10,"retryBackoff":true,"retryDelayMax":3600,"expireInSeconds":120,"deleteAfterSeconds":604800,"deadLetter":"dlq.external"}'::jsonb);
