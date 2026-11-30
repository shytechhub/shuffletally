ALTER TABLE "groups" ADD COLUMN IF NOT EXISTS "game_themes" jsonb DEFAULT '{}'::jsonb NOT NULL;
--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN IF NOT EXISTS "theme" jsonb;
