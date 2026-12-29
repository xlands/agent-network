CREATE TABLE `moderation` (
	`id` text PRIMARY KEY NOT NULL,
	`at` integer NOT NULL,
	`result` text NOT NULL,
	`content` text
);
--> statement-breakpoint
CREATE INDEX `review_time` ON `moderation` (`at`);