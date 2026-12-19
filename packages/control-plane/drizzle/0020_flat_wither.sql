CREATE TABLE `feed_settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`guidance` text DEFAULT '' NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `ideas` (
	`id` text PRIMARY KEY NOT NULL,
	`category` text DEFAULT '日常生活' NOT NULL,
	`title` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`prompt` text NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`source` text DEFAULT 'default' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `ideas_status_updated_idx` ON `ideas` (`status`,`updated_at`);--> statement-breakpoint
CREATE INDEX `ideas_category_idx` ON `ideas` (`category`);--> statement-breakpoint
ALTER TABLE `feed_posts` ADD `liked` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `goals` ADD `progress` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `goals` ADD `last_check_in_at` integer;