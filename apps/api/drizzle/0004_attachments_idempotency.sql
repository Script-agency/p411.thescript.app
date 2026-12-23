ALTER TABLE "attachments" ADD COLUMN "idempotency_key" varchar(128);--> statement-breakpoint
ALTER TABLE "attachments" ADD COLUMN "idempotency_request_hash" varchar(64);--> statement-breakpoint
CREATE UNIQUE INDEX "attachments_entry_idempotency_key_unique" ON "attachments" USING btree ("entry_id","idempotency_key") WHERE "attachments"."idempotency_key" is not null;--> statement-breakpoint
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_idempotency_pair_check" CHECK (("attachments"."idempotency_key" is null) = ("attachments"."idempotency_request_hash" is null));