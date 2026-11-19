CREATE TABLE `rfgf_escudos` (
	`club_codigo` text PRIMARY KEY NOT NULL,
	`original` text,
	`propuesto` text,
	`descripcion` text,
	`estado` text DEFAULT 'pendiente' NOT NULL,
	`intentos` integer DEFAULT 0 NOT NULL,
	`nota` text,
	`error` text,
	`generador_pid` integer,
	`creado_en` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`actualizado_en` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`club_codigo`) REFERENCES `rfgf_clubes`(`codigo`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "rfgf_escudos_estado_ck" CHECK("estado" in ('pendiente', 'generando', 'propuesto', 'aceptado', 'rechazado', 'error')),
	CONSTRAINT "rfgf_escudos_intentos_ck" CHECK("intentos" between 0 and 3)
);
