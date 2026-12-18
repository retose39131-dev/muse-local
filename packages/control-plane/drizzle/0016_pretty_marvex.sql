CREATE TABLE `goals` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`description` text,
	`kind` text DEFAULT 'goal' NOT NULL,
	`category` text DEFAULT 'other' NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`check_in_cron` text,
	`routine_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`routine_id`) REFERENCES `routines`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `goals_kind_status_idx` ON `goals` (`kind`,`status`);--> statement-breakpoint
CREATE INDEX `goals_routine_idx` ON `goals` (`routine_id`);--> statement-breakpoint
ALTER TABLE `assistant_profile` ADD `soul_markdown` text DEFAULT '' NOT NULL;