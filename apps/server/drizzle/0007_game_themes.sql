ALTER TABLE "groups" ADD COLUMN "game_themes" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "theme" jsonb;