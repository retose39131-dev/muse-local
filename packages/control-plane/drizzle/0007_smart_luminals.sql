CREATE TABLE `budget_settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`max_steps_per_run` integer DEFAULT 16 NOT NULL,
	`max_cost_per_run_micros` integer DEFAULT 5000000 NOT NULL,
	`daily_budget_micros` integer DEFAULT 25000000 NOT NULL,
	`monthly_budget_micros` integer DEFAULT 200000000 NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `run_budget_overrides` (
	`run_id` text PRIMARY KEY NOT NULL,
	`max_steps` integer,
	`max_cost_micros` integer,
	`daily_budget_micros` integer,
	`monthly_budget_micros` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`run_id`) REFERENCES `runs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `usage_records` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`provider` text NOT NULL,
	`model` text NOT NULL,
	`role` text NOT NULL,
	`thread_id` text,
	`run_id` text,
	`routine_id` text,
	`input_tokens` integer DEFAULT 0 NOT NULL,
	`output_tokens` integer DEFAULT 0 NOT NULL,
	`cost_micros` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `usage_records_created_idx` ON `usage_records` (`created_at`);--> statement-breakpoint
CREATE INDEX `usage_records_model_idx` ON `usage_records` (`provider`,`model`);--> statement-breakpoint
CREATE INDEX `usage_records_thread_idx` ON `usage_records` (`thread_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `usage_records_run_idx` ON `usage_records` (`run_id`);--> statement-breakpoint
CREATE INDEX `usage_records_routine_idx` ON `usage_records` (`routine_id`);--> statement-breakpoint
CREATE INDEX `usage_records_role_idx` ON `usage_records` (`role`);