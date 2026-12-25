CREATE TABLE pilot_sync (
 id INTEGER PRIMARY KEY CHECK(id=1), tenant TEXT, cursor INTEGER NOT NULL DEFAULT 1,
 next_ms INTEGER NOT NULL DEFAULT 0, last_ms INTEGER, pulse INTEGER, lease TEXT, until_ms INTEGER NOT NULL DEFAULT 0,
 revision INTEGER NOT NULL DEFAULT 0, error TEXT, scans INTEGER NOT NULL DEFAULT 0, create_ms INTEGER NOT NULL DEFAULT 0, pause_ms INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE TABLE pilot_inbox (
 id TEXT PRIMARY KEY, event_key TEXT NOT NULL UNIQUE, shipment TEXT NOT NULL, contact TEXT NOT NULL,
 seed TEXT NOT NULL, opened INTEGER NOT NULL, attempted INTEGER NOT NULL,
 summary TEXT NOT NULL, payload TEXT, owner TEXT, touched INTEGER, lease TEXT, until_ms INTEGER NOT NULL DEFAULT 0,
 remind_ms INTEGER, reminder INTEGER, ended INTEGER, answered INTEGER, retry_ms INTEGER, superseded INTEGER
);
--> statement-breakpoint
CREATE INDEX pilot_due ON pilot_inbox(remind_ms);
--> statement-breakpoint
CREATE INDEX pilot_retry ON pilot_inbox(retry_ms);
--> statement-breakpoint
CREATE INDEX pilot_awb ON pilot_inbox(shipment,attempted);
--> statement-breakpoint
CREATE INDEX pilot_contact ON pilot_inbox(contact);
