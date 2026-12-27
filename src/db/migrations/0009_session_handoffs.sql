CREATE TABLE `session_handoffs` (
	`seq` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`id` text NOT NULL,
	`project` text DEFAULT '' NOT NULL,
	`handoff_type` text NOT NULL,
	`context` text NOT NULL,
	`verify_claims` text,
	`created_at` integer NOT NULL,
	`source` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `session_handoffs_id_unique` ON `session_handoffs` (`id`);--> statement-breakpoint
CREATE INDEX `idx_session_project_created` ON `session_handoffs` (`project`,`created_at`);--> statement-breakpoint
-- Same as 0008: a database whose last migration is newer than 0008's timestamp skips 0008.
CREATE TABLE IF NOT EXISTS `threat_scan_log` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`timestamp` text NOT NULL,
	`source` text NOT NULL,
	`pattern_preview` text,
	`threats` text,
	`action` text NOT NULL,
	`agent` text,
	`project` text
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_threat_scan_timestamp` ON `threat_scan_log` (`timestamp`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_threat_scan_source` ON `threat_scan_log` (`source`);
