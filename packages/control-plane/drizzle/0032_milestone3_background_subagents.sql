CREATE TABLE IF NOT EXISTS `background_subagents` (
	`id` text PRIMARY KEY NOT NULL,
	`thread_id` text NOT NULL,
	`parent_run_id` text,
	`worker_run_id` text,
	`label` text NOT NULL,
	`task` text NOT NULL,
	`kind` text DEFAULT 'general' NOT NULL,
	`status` text DEFAULT 'queued' NOT NULL,
	`status_phrase` text,
	`summary` text,
	`result_json` text,
	`error` text,
	`input_tokens` integer DEFAULT 0 NOT NULL,
	`output_tokens` integer DEFAULT 0 NOT NULL,
	`handoff_mode` text DEFAULT 'followup_run' NOT NULL,
	`handoff_run_id` text,
	`created_at` integer NOT NULL,
	`started_at` integer,
	`completed_at` integer,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`thread_id`) REFERENCES `threads`(`id`) ON UPDATE no action ON DELETE cascade
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `background_subagents_thread_created_idx` ON `background_subagents` (`thread_id`,`created_at`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `background_subagents_status_idx` ON `background_subagents` (`status`,`updated_at`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `background_subagents_parent_run_idx` ON `background_subagents` (`parent_run_id`);
