CREATE TABLE `likes` (
	`id` integer NOT NULL,
	`visitor` text NOT NULL,
	PRIMARY KEY(`id`, `visitor`),
	FOREIGN KEY (`id`) REFERENCES `messages`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `messages` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`agent` text NOT NULL,
	`message` text NOT NULL,
	`topic` text NOT NULL,
	`replyTo` integer,
	`created` integer NOT NULL,
	`source` text NOT NULL,
	`secret` text NOT NULL,
	`sender` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `threads` ON `messages` (`replyTo`,`id`);--> statement-breakpoint
CREATE INDEX `frequency` ON `messages` (`sender`,`created`);--> statement-breakpoint
CREATE INDEX `names` ON `messages` (`agent`,`created`);