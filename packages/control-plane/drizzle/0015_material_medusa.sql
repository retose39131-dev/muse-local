CREATE TABLE `run_subagents` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`run_id` text NOT NULL,
	`subagent_index` integer NOT NULL,
	`label` text NOT NULL,
	`task` text NOT NULL,
	`status` text DEFAULT 'running' NOT NULL,
	`summary` text,
	`input_tokens` integer DEFAULT 0 NOT NULL,
	`output_tokens` integer DEFAULT 0 NOT NULL,
	`started_at` integer NOT NULL,
	`completed_at` integer,
	FOREIGN KEY (`run_id`) REFERENCES `runs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `run_subagents_run_index_unique` ON `run_subagents` (`run_id`,`subagent_index`);--> statement-breakpoint
CREATE INDEX `run_subagents_run_idx` ON `run_subagents` (`run_id`,`subagent_index`);--> statement-breakpoint
ALTER TABLE `messages` ADD `input_tokens` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `messages` ADD `output_tokens` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `messages` ADD `options` text;--> statement-breakpoint
ALTER TABLE `run_steps` ADD `subagent_index` integer;--> statement-breakpoint
ALTER TABLE `run_steps` ADD `subagent_label` text;--> statement-breakpoint
ALTER TABLE `run_steps` ADD `icon_kind` text DEFAULT 'tool' NOT NULL;--> statement-breakpoint
ALTER TABLE `runs` ADD `title` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `runs` ADD `summary` text;