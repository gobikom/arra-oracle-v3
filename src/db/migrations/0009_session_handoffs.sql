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
CREATE INDEX `idx_session_project_created` ON `session_handoffs` (`project`,`created_at`);