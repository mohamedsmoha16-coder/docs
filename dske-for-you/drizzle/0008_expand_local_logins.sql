CREATE TABLE `workspace_local_logins` (
	`userId` int NOT NULL,
	`phone` varchar(11) NOT NULL,
	`passwordHash` varchar(160) NOT NULL,
	`failedCount` int NOT NULL DEFAULT 0,
	`lockedUntil` timestamp,
	`sessionVersion` int NOT NULL DEFAULT 1,
	`resetCodeHash` varchar(160),
	`resetCodeUntil` timestamp,
	`passwordSetAt` timestamp NOT NULL DEFAULT (now()),
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `workspace_local_logins_userId` PRIMARY KEY(`userId`),
	CONSTRAINT `workspace_local_logins_phone_unique` UNIQUE(`phone`)
);
--> statement-breakpoint
ALTER TABLE `workspace_local_logins` ADD CONSTRAINT `workspace_local_logins_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;