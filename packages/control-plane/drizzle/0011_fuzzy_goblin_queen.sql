CREATE TABLE `connector_connections` (
	`provider` text PRIMARY KEY NOT NULL,
	`status` text DEFAULT 'disconnected' NOT NULL,
	`redirect_uri` text,
	`client_id_last4` text,
	`account_email` text,
	`scopes` text,
	`access_token_expires_at` integer,
	`connected_at` integer,
	`last_refresh_at` integer,
	`last_error` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `connector_oauth_states` (
	`state` text PRIMARY KEY NOT NULL,
	`provider` text NOT NULL,
	`redirect_uri` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `connector_oauth_states_expires_idx` ON `connector_oauth_states` (`expires_at`);--> statement-breakpoint
CREATE TABLE `connector_permission_settings` (
	`connector` text NOT NULL,
	`access` text NOT NULL,
	`effect` text NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `connector_permission_settings_unique` ON `connector_permission_settings` (`connector`,`access`);