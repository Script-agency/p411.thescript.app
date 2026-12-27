CREATE EXTENSION IF NOT EXISTS "pg_trgm";
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "entries_title_trgm_idx" ON "entries" USING gin ("title" gin_trgm_ops);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "entries_description_trgm_idx" ON "entries" USING gin ("description" gin_trgm_ops);
