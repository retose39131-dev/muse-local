CREATE TABLE `feed_posts` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`content` text NOT NULL,
	`summary` text,
	`url` text,
	`source` text,
	`category` text,
	`tags` text,
	`thread_id` text,
	`run_id` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `feed_posts_created_idx` ON `feed_posts` (`created_at`);--> statement-breakpoint
CREATE INDEX `feed_posts_thread_idx` ON `feed_posts` (`thread_id`);--> statement-breakpoint
CREATE TABLE `search_settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`provider` text DEFAULT 'duckduckgo' NOT NULL,
	`searxng_url` text,
	`updated_at` integer NOT NULL
);
