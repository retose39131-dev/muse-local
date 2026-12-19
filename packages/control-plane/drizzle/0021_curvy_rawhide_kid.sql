CREATE TABLE `message_reactions` (
	`message_id` integer NOT NULL,
	`emoji` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`message_id`, `emoji`),
	FOREIGN KEY (`message_id`) REFERENCES `messages`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `message_reactions_message_idx` ON `message_reactions` (`message_id`);--> statement-breakpoint
ALTER TABLE `messages` ADD `selected_option` text;--> statement-breakpoint
ALTER TABLE `messages` ADD `selected_option_at` integer;--> statement-breakpoint
ALTER TABLE `messages` ADD `reply_to_message_id` integer;--> statement-breakpoint
CREATE INDEX `messages_reply_to_idx` ON `messages` (`reply_to_message_id`);--> statement-breakpoint
ALTER TABLE `threads` ADD `last_read_at` integer;