CREATE TABLE `workspace_wifi_codes` (
	`id` int AUTO_INCREMENT NOT NULL,
	`code` varchar(16) NOT NULL,
	`kind` enum('session','emergency') NOT NULL,
	`sessionId` int,
	`minutes` int,
	`createdById` int,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`firstSeenAt` timestamp,
	`lastSeenAt` timestamp,
	`revokedAt` timestamp,
	`exhaustedAt` timestamp,
	CONSTRAINT `workspace_wifi_codes_id` PRIMARY KEY(`id`),
	CONSTRAINT `workspace_wifi_codes_code_unique` UNIQUE(`code`),
	CONSTRAINT `workspace_wifi_codes_sessionId_unique` UNIQUE(`sessionId`)
);
--> statement-breakpoint
ALTER TABLE `workspace_wifi_codes` ADD CONSTRAINT `workspace_wifi_codes_sessionId_workspace_sessions_id_fk` FOREIGN KEY (`sessionId`) REFERENCES `workspace_sessions`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `workspace_wifi_codes_kind` ON `workspace_wifi_codes` (`kind`,`revokedAt`);