CREATE TABLE `run_taints` (
	`run_id` text PRIMARY KEY NOT NULL,
	`sources` text NOT NULL,
	`tainted_at` integer NOT NULL
);
