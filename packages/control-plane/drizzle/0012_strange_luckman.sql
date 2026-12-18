CREATE TABLE `connector_mcp_servers` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`transport` text NOT NULL,
	`url` text,
	`command` text,
	`args` text DEFAULT '[]' NOT NULL,
	`header_names` text DEFAULT '[]' NOT NULL,
	`env_names` text DEFAULT '[]' NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`status` text DEFAULT 'disconnected' NOT NULL,
	`last_error` text,
	`server_name` text,
	`server_version` text,
	`protocol_version` text,
	`restart_count` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `connector_mcp_tools` (
	`id` text PRIMARY KEY NOT NULL,
	`server_id` text NOT NULL,
	`name` text NOT NULL,
	`agent_tool_name` text NOT NULL,
	`description` text,
	`input_schema` text DEFAULT '{}' NOT NULL,
	`annotations` text,
	`read_only` integer DEFAULT false NOT NULL,
	`default_effect` text DEFAULT 'ask' NOT NULL,
	`policy_id` text,
	`discovered_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`server_id`) REFERENCES `connector_mcp_servers`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `connector_mcp_tools_server_name_unique` ON `connector_mcp_tools` (`server_id`,`name`);--> statement-breakpoint
CREATE INDEX `connector_mcp_tools_server_idx` ON `connector_mcp_tools` (`server_id`);--> statement-breakpoint
CREATE INDEX `connector_mcp_tools_agent_name_idx` ON `connector_mcp_tools` (`agent_tool_name`);