CREATE TABLE `artifacts` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`file_name` text NOT NULL,
	`storage_path` text NOT NULL,
	`kind` text DEFAULT 'other' NOT NULL,
	`mime_type` text NOT NULL,
	`size` integer NOT NULL,
	`thread_id` text,
	`run_id` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `artifacts_created_idx` ON `artifacts` (`created_at`);--> statement-breakpoint
CREATE INDEX `artifacts_thread_idx` ON `artifacts` (`thread_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `artifacts_run_idx` ON `artifacts` (`run_id`);--> statement-breakpoint
CREATE INDEX `artifacts_kind_idx` ON `artifacts` (`kind`);