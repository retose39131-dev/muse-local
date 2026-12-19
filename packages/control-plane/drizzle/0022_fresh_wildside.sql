CREATE TABLE `heartbeat_settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`interval_minutes` integer DEFAULT 30 NOT NULL,
	`next_check_at` integer,
	`last_checked_at` integer,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `notification_dedups` (
	`key` text PRIMARY KEY NOT NULL,
	`last_dispatched_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `notification_dedups_updated_idx` ON `notification_dedups` (`updated_at`);--> statement-breakpoint
CREATE TABLE `owner_settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`timezone` text DEFAULT 'Asia/Shanghai' NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_routines` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`schedule_type` text DEFAULT 'cron' NOT NULL,
	`cron_expression` text,
	`run_at` integer,
	`timezone` text,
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
	`next_run_at` integer,
	`completed_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`thread_id`) REFERENCES `threads`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_routines`("id", "name", "schedule_type", "cron_expression", "run_at", "timezone", "instruction", "thread_id", "enabled", "consecutive_failures", "failure_threshold", "paused_reason", "last_run_id", "last_run_at", "last_status", "last_error", "next_run_at", "completed_at", "created_at", "updated_at") SELECT "id", "name", 'cron', "cron_expression", NULL, NULL, "instruction", "thread_id", "enabled", "consecutive_failures", "failure_threshold", "paused_reason", "last_run_id", "last_run_at", "last_status", "last_error", "next_run_at", NULL, "created_at", "updated_at" FROM `routines`;--> statement-breakpoint
DROP TABLE `routines`;--> statement-breakpoint
ALTER TABLE `__new_routines` RENAME TO `routines`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `routines_enabled_next_run_idx` ON `routines` (`enabled`,`next_run_at`);--> statement-breakpoint
CREATE INDEX `routines_thread_idx` ON `routines` (`thread_id`);--> statement-breakpoint
ALTER TABLE `notification_settings` ADD `quiet_hours_enabled` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `notification_settings` ADD `quiet_start` text DEFAULT '23:00' NOT NULL;--> statement-breakpoint
ALTER TABLE `notification_settings` ADD `quiet_end` text DEFAULT '08:00' NOT NULL;--> statement-breakpoint
ALTER TABLE `notification_settings` ADD `dedup_window_minutes` integer DEFAULT 5 NOT NULL;--> statement-breakpoint
ALTER TABLE `runs` ADD `run_kind` text DEFAULT 'chat' NOT NULL;
--> statement-breakpoint
UPDATE `runs` SET `run_kind` = 'routine' WHERE `routine_id` IS NOT NULL;--> statement-breakpoint
UPDATE `runs` SET `run_kind` = 'heartbeat' WHERE `run_kind` = 'chat' AND `title` = 'Heartbeat';
