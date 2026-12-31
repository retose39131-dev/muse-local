CREATE TABLE `api_access_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`thread_id` text,
	`run_id` text,
	`service_name` text NOT NULL,
	`provider_kind` text DEFAULT 'bearer_token' NOT NULL,
	`allowed_hosts_json` text DEFAULT '[]' NOT NULL,
	`allowed_methods_json` text,
	`header_name` text DEFAULT 'Authorization' NOT NULL,
	`header_prefix` text,
	`vault_scope` text DEFAULT 'api_access' NOT NULL,
	`vault_name` text NOT NULL,
	`description` text NOT NULL,
	`docs_url` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`standin_token_id` text,
	`token_prefix` text,
	`rejection_reason` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`fulfilled_at` integer,
	FOREIGN KEY (`thread_id`) REFERENCES `threads`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `api_access_requests_status_updated_idx` ON `api_access_requests` (`status`,`updated_at`);
--> statement-breakpoint
CREATE INDEX `api_access_requests_service_idx` ON `api_access_requests` (`service_name`);
--> statement-breakpoint
CREATE TABLE `forget_plans` (
	`id` text PRIMARY KEY NOT NULL,
	`thread_id` text,
	`run_id` text,
	`query` text NOT NULL,
	`domains_json` text DEFAULT '[]' NOT NULL,
	`targets_json` text DEFAULT '[]' NOT NULL,
	`counts_json` text DEFAULT '{}' NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	`confirmed_at` integer,
	`result_json` text
);
--> statement-breakpoint
CREATE INDEX `forget_plans_status_created_idx` ON `forget_plans` (`status`,`created_at`);
--> statement-breakpoint
CREATE TABLE `goal_subgoals` (
	`id` text PRIMARY KEY NOT NULL,
	`goal_id` text NOT NULL,
	`title` text NOT NULL,
	`completed` integer DEFAULT false NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`completed_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`goal_id`) REFERENCES `goals`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `goal_subgoals_goal_order_idx` ON `goal_subgoals` (`goal_id`,`sort_order`);
--> statement-breakpoint
CREATE TABLE `goal_progress_entries` (
	`id` text PRIMARY KEY NOT NULL,
	`goal_id` text NOT NULL,
	`entry_date` text NOT NULL,
	`note` text NOT NULL,
	`delta_percent` integer,
	`progress_percent` integer,
	`subgoal_id` text,
	`source` text DEFAULT 'agent' NOT NULL,
	`run_id` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`goal_id`) REFERENCES `goals`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`subgoal_id`) REFERENCES `goal_subgoals`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `goal_progress_entries_goal_date_idx` ON `goal_progress_entries` (`goal_id`,`entry_date`,`created_at`);
--> statement-breakpoint
CREATE TABLE `self_improvement_settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`interval_minutes` integer DEFAULT 360 NOT NULL,
	`memory_consolidation_enabled` integer DEFAULT true NOT NULL,
	`people_dossiers_enabled` integer DEFAULT true NOT NULL,
	`feed_ideas_curation_enabled` integer DEFAULT true NOT NULL,
	`skill_review_enabled` integer DEFAULT true NOT NULL,
	`last_run_at` integer,
	`next_run_at` integer,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `self_improvement_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`trigger` text DEFAULT 'manual' NOT NULL,
	`tasks_json` text DEFAULT '[]' NOT NULL,
	`status` text DEFAULT 'running' NOT NULL,
	`summary` text,
	`details_json` text DEFAULT '{}' NOT NULL,
	`error` text,
	`started_at` integer NOT NULL,
	`completed_at` integer
);
--> statement-breakpoint
CREATE INDEX `self_improvement_runs_started_idx` ON `self_improvement_runs` (`started_at`);
