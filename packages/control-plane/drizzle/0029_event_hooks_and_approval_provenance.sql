CREATE TABLE `event_hooks` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`url` text NOT NULL,
	`method` text DEFAULT 'GET' NOT NULL,
	`headers` text,
	`body` text,
	`cron_expression` text NOT NULL,
	`timezone` text,
	`extract_mode` text DEFAULT 'json_items' NOT NULL,
	`items_path` text,
	`id_field` text,
	`title_field` text,
	`url_field` text,
	`url_template` text,
	`summary_field` text,
	`regex_match` text,
	`action_mode` text DEFAULT 'run' NOT NULL,
	`instruction` text DEFAULT '' NOT NULL,
	`thread_id` text NOT NULL,
	`seed_on_first_run` integer DEFAULT true NOT NULL,
	`baseline_status` text DEFAULT 'unseeded' NOT NULL,
	`seen_ids` text DEFAULT '[]' NOT NULL,
	`last_digest` text,
	`last_snapshot` text,
	`enabled` integer DEFAULT true NOT NULL,
	`consecutive_failures` integer DEFAULT 0 NOT NULL,
	`failure_threshold` integer DEFAULT 5 NOT NULL,
	`paused_reason` text,
	`pending_approval_id` text,
	`trigger_count` integer DEFAULT 0 NOT NULL,
	`last_checked_at` integer,
	`last_triggered_at` integer,
	`last_run_id` text,
	`last_status` text,
	`last_error` text,
	`next_check_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`thread_id`) REFERENCES `threads`(`id`) ON UPDATE no action ON DELETE cascade
);--> statement-breakpoint
CREATE INDEX `event_hooks_enabled_next_check_idx` ON `event_hooks` (`enabled`,`next_check_at`);--> statement-breakpoint
CREATE INDEX `event_hooks_thread_idx` ON `event_hooks` (`thread_id`);--> statement-breakpoint
CREATE TABLE `event_hook_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`hook_id` text NOT NULL,
	`kind` text NOT NULL,
	`new_item_count` integer DEFAULT 0 NOT NULL,
	`items` text DEFAULT '[]' NOT NULL,
	`run_id` text,
	`summary` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`hook_id`) REFERENCES `event_hooks`(`id`) ON UPDATE no action ON DELETE cascade
);--> statement-breakpoint
CREATE INDEX `event_hook_events_hook_created_idx` ON `event_hook_events` (`hook_id`,`created_at`);--> statement-breakpoint
ALTER TABLE `runs` ADD `event_hook_id` text;--> statement-breakpoint
ALTER TABLE `sentinel_approvals` ADD `policy_domain` text;--> statement-breakpoint
ALTER TABLE `sentinel_approvals` ADD `source_kind` text;--> statement-breakpoint
ALTER TABLE `sentinel_approvals` ADD `source_id` text;--> statement-breakpoint
ALTER TABLE `sentinel_approvals` ADD `source_name` text;
