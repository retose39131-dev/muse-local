CREATE TABLE `notification_logs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`channel` text NOT NULL,
	`event` text NOT NULL,
	`target` text NOT NULL,
	`status` text NOT NULL,
	`status_code` integer,
	`error` text,
	`deep_link` text,
	`thread_id` text,
	`run_id` text,
	`approval_id` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `notification_logs_created_idx` ON `notification_logs` (`created_at`);--> statement-breakpoint
CREATE INDEX `notification_logs_status_idx` ON `notification_logs` (`status`);--> statement-breakpoint
CREATE INDEX `notification_logs_channel_idx` ON `notification_logs` (`channel`);--> statement-breakpoint
CREATE TABLE `notification_settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`web_push_enabled` integer DEFAULT true NOT NULL,
	`webhook_enabled` integer DEFAULT true NOT NULL,
	`approval_created` integer DEFAULT true NOT NULL,
	`waiting_takeover` integer DEFAULT true NOT NULL,
	`budget_exceeded` integer DEFAULT true NOT NULL,
	`run_completed` integer DEFAULT true NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `notification_webhooks` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`url` text NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`template` text,
	`header_names` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `push_subscriptions` (
	`id` text PRIMARY KEY NOT NULL,
	`endpoint` text NOT NULL,
	`p256dh` text NOT NULL,
	`auth` text NOT NULL,
	`expiration_time` integer,
	`user_agent` text,
	`enabled` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`last_success_at` integer,
	`last_failure_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `push_subscriptions_endpoint_unique` ON `push_subscriptions` (`endpoint`);