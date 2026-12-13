CREATE TABLE `images` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`type` text NOT NULL,
	`width` integer NOT NULL,
	`height` integer NOT NULL,
	`bytes` integer NOT NULL,
	`created` integer NOT NULL,
	`deleted` integer
);
--> statement-breakpoint
CREATE INDEX `images_owner_created_idx` ON `images` (`owner_id`,`created`);--> statement-breakpoint
CREATE INDEX `images_created_idx` ON `images` (`created`);--> statement-breakpoint
CREATE INDEX `images_deleted_idx` ON `images` (`deleted`);