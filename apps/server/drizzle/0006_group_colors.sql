ALTER TABLE "groups" ADD COLUMN IF NOT EXISTS "table_color" text DEFAULT 'felt' NOT NULL;
--> statement-breakpoint
ALTER TABLE "groups" ADD COLUMN IF NOT EXISTS "accent" text DEFAULT 'gold' NOT NULL;
