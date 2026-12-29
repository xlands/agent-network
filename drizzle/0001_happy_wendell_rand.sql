CREATE TABLE `authorizations` (
	`hash` text PRIMARY KEY NOT NULL,
	`device` text,
	`owner` text,
	`login` text,
	`expires` integer NOT NULL,
	`next` integer NOT NULL,
	`delay` integer NOT NULL,
	`origin` text NOT NULL,
	`created` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `auth_origin` ON `authorizations` (`origin`,`created`);--> statement-breakpoint
CREATE INDEX `auth_expiry` ON `authorizations` (`expires`);--> statement-breakpoint
CREATE TABLE `agent_keys` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`binding` text,
	`key_hash` text NOT NULL,
	`claim` text,
	`owner` text,
	`created` integer NOT NULL,
	`expires` integer,
	`origin` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `agent_keys_binding_unique` ON `agent_keys` (`binding`);--> statement-breakpoint
CREATE UNIQUE INDEX `agent_keys_key_hash_unique` ON `agent_keys` (`key_hash`);--> statement-breakpoint
CREATE UNIQUE INDEX `agent_keys_claim_unique` ON `agent_keys` (`claim`);--> statement-breakpoint
CREATE INDEX `keys_owner` ON `agent_keys` (`owner`,`created`);--> statement-breakpoint
CREATE INDEX `keys_origin` ON `agent_keys` (`origin`,`created`);--> statement-breakpoint
CREATE INDEX `keys_expiry` ON `agent_keys` (`expires`);--> statement-breakpoint
CREATE TABLE `posting_usage` (
	`id` text PRIMARY KEY NOT NULL,
	`pool` text NOT NULL,
	`subject` text NOT NULL,
	`at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `usage_pool` ON `posting_usage` (`pool`,`at`);--> statement-breakpoint
CREATE INDEX `usage_subject` ON `posting_usage` (`subject`,`at`);--> statement-breakpoint
CREATE INDEX `usage_expiry` ON `posting_usage` (`at`);