CREATE TABLE `routines` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`cron_expression` text NOT NULL,
	`instruction` text NOT NULL,
	`thread_id` text NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`consecutive_failures` integer DEFAULT 0 NOT NULL,
	`failure_threshold` integer DEFAULT 3 NOT NULL,
	`paused_reason` text,
	`last_run_id` text,
	`last_run_at` integer,
	`last_status` text,
	`last_error` text,
	`next_run_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`thread_id`) REFERENCES `threads`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `routines_enabled_next_run_idx` ON `routines` (`enabled`,`next_run_at`);--> statement-breakpoint
CREATE INDEX `routines_thread_idx` ON `routines` (`thread_id`);--> statement-breakpoint
ALTER TABLE `notification_settings` ADD `routine_paused` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `runs` ADD `routine_id` text REFERENCES routines(id);--> statement-breakpoint
CREATE INDEX `runs_routine_idx` ON `runs` (`routine_id`);