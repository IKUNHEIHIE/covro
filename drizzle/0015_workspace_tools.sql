CREATE TABLE `model_runs` (
	`thread_id` text NOT NULL,
	`turn_id` text NOT NULL,
	`project_id` text,
	`model` text,
	`status` text NOT NULL,
	`duration_ms` integer,
	`total_tokens` integer,
	`output_tokens` integer,
	`finished_at` integer NOT NULL,
	PRIMARY KEY(`thread_id`, `turn_id`)
);
--> statement-breakpoint
CREATE INDEX `model_runs_by_project` ON `model_runs` (`project_id`,`finished_at`);--> statement-breakpoint
CREATE TABLE `workspace_texts` (
	`scope` text PRIMARY KEY NOT NULL,
	`revision` integer NOT NULL,
	`body` text NOT NULL,
	`enabled` integer NOT NULL,
	`updated_at` integer NOT NULL
);
