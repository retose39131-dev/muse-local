CREATE TABLE `browser_permission_settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`visit` text DEFAULT 'allow' NOT NULL,
	`form` text DEFAULT 'ask' NOT NULL,
	`download` text DEFAULT 'allow' NOT NULL,
	`upload` text DEFAULT 'ask' NOT NULL,
	`credentials` text DEFAULT 'ask' NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `permission_preset_settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`connector_default` text DEFAULT 'partial' NOT NULL,
	`network_default` text DEFAULT 'partial' NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `website_credentials` (
	`id` text PRIMARY KEY NOT NULL,
	`url` text NOT NULL,
	`name` text NOT NULL,
	`username` text NOT NULL,
	`password_ciphertext` text NOT NULL,
	`password_iv` text NOT NULL,
	`password_auth_tag` text NOT NULL,
	`password_key_version` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `sentinel_approvals` ADD `decision_scope` text;