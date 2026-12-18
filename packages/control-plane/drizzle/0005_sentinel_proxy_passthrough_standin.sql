CREATE TABLE `sentinel_passthrough_domains` (
	`id` text PRIMARY KEY NOT NULL,
	`domain` text NOT NULL,
	`description` text,
	`enabled` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sentinel_passthrough_domains_domain_unique` ON `sentinel_passthrough_domains` (`domain`);--> statement-breakpoint
CREATE TABLE `sentinel_standin_tokens` (
	`id` text PRIMARY KEY NOT NULL,
	`label` text NOT NULL,
	`token_hash` text NOT NULL,
	`token_prefix` text NOT NULL,
	`allowed_hosts` text NOT NULL,
	`allowed_methods` text,
	`vault_scope` text NOT NULL,
	`vault_name` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sentinel_standin_tokens_hash_unique` ON `sentinel_standin_tokens` (`token_hash`);--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_sentinel_approvals` (
	`id` text PRIMARY KEY NOT NULL,
	`run_id` text,
	`thread_id` text,
	`tool_call_id` text,
	`tool_name` text NOT NULL,
	`action_kind` text NOT NULL,
	`target` text NOT NULL,
	`method` text NOT NULL,
	`path` text,
	`params` text NOT NULL,
	`edited_params` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`feedback` text,
	`remember` integer DEFAULT false NOT NULL,
	`policy_id` text,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`decided_at` integer,
	FOREIGN KEY (`run_id`) REFERENCES `runs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_sentinel_approvals`("id", "run_id", "thread_id", "tool_call_id", "tool_name", "action_kind", "target", "method", "path", "params", "edited_params", "status", "feedback", "remember", "policy_id", "created_at", "expires_at", "decided_at") SELECT "id", "run_id", "thread_id", "tool_call_id", "tool_name", "action_kind", "target", "method", "path", "params", "edited_params", "status", "feedback", "remember", "policy_id", "created_at", "expires_at", "decided_at" FROM `sentinel_approvals`;--> statement-breakpoint
DROP TABLE `sentinel_approvals`;--> statement-breakpoint
ALTER TABLE `__new_sentinel_approvals` RENAME TO `sentinel_approvals`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `sentinel_approvals_status_expires_idx` ON `sentinel_approvals` (`status`,`expires_at`);--> statement-breakpoint
CREATE INDEX `sentinel_approvals_run_idx` ON `sentinel_approvals` (`run_id`);--> statement-breakpoint
CREATE INDEX `sentinel_approvals_thread_idx` ON `sentinel_approvals` (`thread_id`,`created_at`);