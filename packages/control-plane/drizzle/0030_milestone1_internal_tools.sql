ALTER TABLE `event_hooks` ADD `kind` text DEFAULT 'http' NOT NULL;--> statement-breakpoint
ALTER TABLE `event_hooks` ADD `script_path` text;--> statement-breakpoint
ALTER TABLE `event_hooks` ADD `script_command` text;--> statement-breakpoint
ALTER TABLE `event_hooks` ADD `disable_after_run` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `event_hooks` ADD `backoff_until` integer;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `thread_todos` (
	`thread_id` text PRIMARY KEY NOT NULL,
	`items` text DEFAULT '[]' NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`thread_id`) REFERENCES `threads`(`id`) ON UPDATE no action ON DELETE cascade
);
