CREATE TABLE `assistant_profile` (
	`id` integer PRIMARY KEY NOT NULL,
	`name` text DEFAULT 'Phoenix' NOT NULL,
	`locale` text DEFAULT 'zh-CN' NOT NULL,
	`avatar_kind` text DEFAULT 'preset' NOT NULL,
	`avatar_preset` text DEFAULT 'phoenix' NOT NULL,
	`avatar_file` text,
	`avatar_mime_type` text,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `custom_providers` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`protocol` text NOT NULL,
	`base_url` text NOT NULL,
	`header_names` text DEFAULT '[]' NOT NULL,
	`key_last4` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `provider_models` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`provider` text NOT NULL,
	`model` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `provider_models_provider_model_unique` ON `provider_models` (`provider`,`model`);--> statement-breakpoint
CREATE INDEX `provider_models_provider_idx` ON `provider_models` (`provider`);