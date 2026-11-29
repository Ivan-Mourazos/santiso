PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_partido_directo_eventos` (
	`id` text PRIMARY KEY NOT NULL,
	`partido_id` text NOT NULL,
	`tipo` text NOT NULL,
	`lado` text NOT NULL,
	`propia` integer DEFAULT false NOT NULL,
	`parte` integer NOT NULL,
	`minuto` integer,
	`jugador_id` text,
	`jugador_sale_id` text,
	`dorsal` integer,
	`dorsal_sale` integer,
	`nota` text DEFAULT '' NOT NULL,
	`creado_en` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`actualizado_en` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`partido_id`) REFERENCES `partidos`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`jugador_id`) REFERENCES `jugadores`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`jugador_sale_id`) REFERENCES `jugadores`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "partido_directo_eventos_tipo_ck" CHECK("tipo" in ('gol', 'tarjeta_amarilla', 'tarjeta_roja', 'cambio', 'nota')),
	CONSTRAINT "partido_directo_eventos_lado_ck" CHECK("lado" in ('propio', 'rival')),
	CONSTRAINT "partido_directo_eventos_parte_ck" CHECK("parte" in (1, 2)),
	CONSTRAINT "partido_directo_eventos_propia_ck" CHECK(not "propia" or "tipo" = 'gol'),
	CONSTRAINT "partido_directo_eventos_minuto_ck" CHECK("minuto" is null or "minuto" between 0 and 130),
	CONSTRAINT "partido_directo_eventos_dorsal_ck" CHECK(("dorsal" is null or "dorsal" >= 0) and ("dorsal_sale" is null or "dorsal_sale" >= 0))
);
--> statement-breakpoint
INSERT INTO `__new_partido_directo_eventos`("id", "partido_id", "tipo", "lado", "propia", "parte", "minuto", "jugador_id", "jugador_sale_id", "dorsal", "dorsal_sale", "nota", "creado_en", "actualizado_en") SELECT "id", "partido_id", "tipo", "lado", "propia", "parte", "minuto", "jugador_id", "jugador_sale_id", "dorsal", "dorsal_sale", "nota", "creado_en", "actualizado_en" FROM `partido_directo_eventos`;--> statement-breakpoint
DROP TABLE `partido_directo_eventos`;--> statement-breakpoint
ALTER TABLE `__new_partido_directo_eventos` RENAME TO `partido_directo_eventos`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `partido_directo_eventos_partido_idx` ON `partido_directo_eventos` (`partido_id`,`parte`,`minuto`);