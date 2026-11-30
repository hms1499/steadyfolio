ALTER TABLE "trades" ADD COLUMN "attempt_id" uuid;--> statement-breakpoint
ALTER TABLE "trades" ADD COLUMN "leg_index" integer;--> statement-breakpoint
ALTER TABLE "trades" ADD COLUMN "calls_id" text;
--> statement-breakpoint
-- Older workers treated a lost outcome as a failure. Keep those wallets blocked for review.
UPDATE trades SET status = 'pending', error = NULL
WHERE status = 'failed' AND (error = 'unresolved' OR error LIKE 'relay PENDING %');
