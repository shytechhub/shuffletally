ALTER TABLE "groups" ADD COLUMN IF NOT EXISTS "house_rules" jsonb DEFAULT '{}'::jsonb NOT NULL;
