CREATE TABLE IF NOT EXISTS `space_definitions` (
	`artifact_id` text PRIMARY KEY NOT NULL,
	`runtime_kind` text DEFAULT 'fullstack' NOT NULL,
	`actions_json` text DEFAULT '[]' NOT NULL,
	`schema_sql` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`artifact_id`) REFERENCES `artifacts`(`id`) ON UPDATE no action ON DELETE cascade
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `spaces_actions` (
	`id` text PRIMARY KEY NOT NULL,
	`artifact_id` text NOT NULL,
	`action` text NOT NULL,
	`caller` text DEFAULT 'agent' NOT NULL,
	`run_id` text,
	`thread_id` text,
	`input_json` text DEFAULT '{}' NOT NULL,
	`result_json` text,
	`status` text DEFAULT 'ok' NOT NULL,
	`error` text,
	`duration_ms` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`artifact_id`) REFERENCES `artifacts`(`id`) ON UPDATE no action ON DELETE cascade
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `spaces_actions_artifact_created_idx` ON `spaces_actions` (`artifact_id`,`created_at`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `spaces_actions_run_idx` ON `spaces_actions` (`run_id`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `chat_widgets` (
	`id` text PRIMARY KEY NOT NULL,
	`thread_id` text NOT NULL,
	`run_id` text,
	`message_id` integer,
	`title` text NOT NULL,
	`caption` text,
	`html` text NOT NULL,
	`height` integer DEFAULT 360 NOT NULL,
	`kind` text DEFAULT 'html' NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`thread_id`) REFERENCES `threads`(`id`) ON UPDATE no action ON DELETE cascade
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `chat_widgets_thread_created_idx` ON `chat_widgets` (`thread_id`,`created_at`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `chat_widgets_run_idx` ON `chat_widgets` (`run_id`);
