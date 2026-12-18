CREATE TABLE `memories` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`content` text NOT NULL,
	`category` text DEFAULT 'fact' NOT NULL,
	`pinned` integer DEFAULT false NOT NULL,
	`source_thread_id` text,
	`source_run_id` text,
	`embedding` text,
	`embedding_model` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `memories_pinned_updated_idx` ON `memories` (`pinned`,`updated_at`);--> statement-breakpoint
CREATE INDEX `memories_category_idx` ON `memories` (`category`);--> statement-breakpoint
CREATE TABLE `memory_settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`auto_extract` integer DEFAULT true NOT NULL,
	`embedding_provider` text,
	`embedding_model` text,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE VIRTUAL TABLE `memories_fts` USING fts5(
	content,
	category,
	content='memories',
	content_rowid='id',
	tokenize='unicode61'
);--> statement-breakpoint
CREATE TRIGGER `memories_fts_ai` AFTER INSERT ON `memories` BEGIN
	INSERT INTO `memories_fts`(rowid, content, category) VALUES (new.id, new.content, new.category);
END;--> statement-breakpoint
CREATE TRIGGER `memories_fts_ad` AFTER DELETE ON `memories` BEGIN
	INSERT INTO `memories_fts`(`memories_fts`, rowid, content, category) VALUES('delete', old.id, old.content, old.category);
END;--> statement-breakpoint
CREATE TRIGGER `memories_fts_au` AFTER UPDATE ON `memories` BEGIN
	INSERT INTO `memories_fts`(`memories_fts`, rowid, content, category) VALUES('delete', old.id, old.content, old.category);
	INSERT INTO `memories_fts`(rowid, content, category) VALUES (new.id, new.content, new.category);
END;
