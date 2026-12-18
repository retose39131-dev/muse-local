CREATE TABLE `sentinel_approvals` (
	`id` text PRIMARY KEY NOT NULL,
	`run_id` text NOT NULL,
	`thread_id` text NOT NULL,
	`tool_call_id` text NOT NULL,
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
CREATE INDEX `sentinel_approvals_status_expires_idx` ON `sentinel_approvals` (`status`,`expires_at`);--> statement-breakpoint
CREATE INDEX `sentinel_approvals_run_idx` ON `sentinel_approvals` (`run_id`);--> statement-breakpoint
CREATE INDEX `sentinel_approvals_thread_idx` ON `sentinel_approvals` (`thread_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `sentinel_audit_logs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`created_at` integer NOT NULL,
	`thread_id` text,
	`run_id` text,
	`tool_call_id` text,
	`tool_name` text,
	`action_kind` text NOT NULL,
	`target` text NOT NULL,
	`method` text NOT NULL,
	`path` text,
	`params` text NOT NULL,
	`decision` text NOT NULL,
	`source` text NOT NULL,
	`policy_id` text,
	`policy_name` text,
	`reason` text NOT NULL,
	`approval_id` text
);
--> statement-breakpoint
CREATE INDEX `sentinel_audit_created_idx` ON `sentinel_audit_logs` (`created_at`);--> statement-breakpoint
CREATE INDEX `sentinel_audit_run_idx` ON `sentinel_audit_logs` (`run_id`);--> statement-breakpoint
CREATE INDEX `sentinel_audit_decision_idx` ON `sentinel_audit_logs` (`decision`);--> statement-breakpoint
CREATE INDEX `sentinel_audit_target_idx` ON `sentinel_audit_logs` (`target`);--> statement-breakpoint
CREATE TABLE `sentinel_policies` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`effect` text NOT NULL,
	`connector` text,
	`action` text,
	`host` text,
	`method` text,
	`path` text,
	`description` text,
	`enabled` integer DEFAULT true NOT NULL,
	`priority` integer DEFAULT 100 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `sentinel_policies_priority_idx` ON `sentinel_policies` (`priority`,`created_at`);--> statement-breakpoint
ALTER TABLE `messages` ADD `tool_call_id` text;--> statement-breakpoint
ALTER TABLE `messages` ADD `tool_name` text;--> statement-breakpoint
ALTER TABLE `messages` ADD `tool_calls` text;--> statement-breakpoint
CREATE TRIGGER `sentinel_audit_logs_immutable_update`
BEFORE UPDATE ON `sentinel_audit_logs`
BEGIN
  SELECT RAISE(ABORT, 'sentinel audit log is immutable');
END;--> statement-breakpoint
CREATE TRIGGER `sentinel_audit_logs_immutable_delete`
BEFORE DELETE ON `sentinel_audit_logs`
BEGIN
  SELECT RAISE(ABORT, 'sentinel audit log is immutable');
END;
