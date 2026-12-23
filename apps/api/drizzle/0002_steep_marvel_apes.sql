ALTER TABLE "entries" ADD COLUMN "room_id" uuid;--> statement-breakpoint
ALTER TABLE "entries" ADD COLUMN "deleted_from_status" "entry_status";--> statement-breakpoint
ALTER TABLE "entries" ADD COLUMN "is_official_template" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "entries" ADD COLUMN "idempotency_key" varchar(128);--> statement-breakpoint
ALTER TABLE "entries" ADD COLUMN "idempotency_request_hash" varchar(64);--> statement-breakpoint
CREATE INDEX "entries_room_id_idx" ON "entries" USING btree ("room_id");--> statement-breakpoint
CREATE INDEX "entries_is_official_template_idx" ON "entries" USING btree ("is_official_template");--> statement-breakpoint
CREATE UNIQUE INDEX "entries_author_idempotency_key_unique" ON "entries" USING btree ("author_id","idempotency_key") WHERE "entries"."idempotency_key" is not null;--> statement-breakpoint
ALTER TABLE "entries" ADD CONSTRAINT "entries_idempotency_pair_check" CHECK (("entries"."idempotency_key" is null) = ("entries"."idempotency_request_hash" is null));