CREATE TABLE workspaces (scope TEXT PRIMARY KEY NOT NULL, handle TEXT UNIQUE, payload TEXT, revision INTEGER NOT NULL DEFAULT 0, lease TEXT, until_ms INTEGER NOT NULL DEFAULT 0, expires INTEGER NOT NULL);
--> statement-breakpoint
CREATE INDEX expiration ON workspaces (expires);
--> statement-breakpoint
CREATE TABLE attempts (tenant TEXT NOT NULL, at_ms INTEGER NOT NULL);
--> statement-breakpoint
CREATE INDEX recent ON attempts (tenant, at_ms);
