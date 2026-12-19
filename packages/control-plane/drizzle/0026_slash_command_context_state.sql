CREATE TABLE `thread_context_state` (
	`thread_id` text PRIMARY KEY NOT NULL,
	`cleared_after_message_id` integer,
	`summary` text,
	`summary_through_message_id` integer,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`thread_id`) REFERENCES `threads`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `messages` ADD `command` text;
