CREATE TABLE `system_files` (
	`path` text PRIMARY KEY NOT NULL,
	`content` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `threads` ADD `title_manually_set` integer DEFAULT false NOT NULL;