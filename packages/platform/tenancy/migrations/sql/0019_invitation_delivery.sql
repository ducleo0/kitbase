ALTER TABLE platform.processed_event DROP CONSTRAINT processed_event_outcome_check;
ALTER TABLE platform.processed_event ADD CONSTRAINT processed_event_outcome_check
  CHECK (outcome IN ('processed', 'skipped_inactive', 'skipped_stale'));
SELECT pgboss.create_queue('dlq.identity.send_invitation_email', '{"policy":"standard","retryLimit":0,"expireInSeconds":120,"deleteAfterSeconds":2592000}'::jsonb);
SELECT pgboss.create_queue('identity.send_invitation_email', '{"policy":"standard","retryLimit":10,"retryDelay":10,"retryBackoff":true,"retryDelayMax":3600,"expireInSeconds":120,"deleteAfterSeconds":604800,"deadLetter":"dlq.identity.send_invitation_email"}'::jsonb);
