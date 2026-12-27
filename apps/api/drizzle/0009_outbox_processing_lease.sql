ALTER TABLE "outbox_events" ADD COLUMN IF NOT EXISTS "locked_until" timestamp with time zone;
