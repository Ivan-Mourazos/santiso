CREATE TABLE `bajas` (
	`id` text PRIMARY KEY NOT NULL,
	`jugador_id` text NOT NULL,
	`tipo` text NOT NULL,
	`zona` text,
	`estado` text DEFAULT 'baja' NOT NULL,
	`desde` text NOT NULL,
	`hasta` text,
	`alta_en` text,
	`nota` text,
	`creado_en` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`actualizado_en` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`jugador_id`) REFERENCES `jugadores`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "bajas_tipo_ck" CHECK("tipo" in ('lesion', 'enfermedad', 'trabajo', 'viaje', 'personal', 'otra')),
	CONSTRAINT "bajas_zona_ck" CHECK("zona" in ('muscular', 'rodilla', 'tobillo', 'pie', 'espalda', 'hombro_brazo', 'cabeza', 'golpe', 'otra')),
	CONSTRAINT "bajas_estado_ck" CHECK("estado" in ('baja', 'recuperacion')),
	CONSTRAINT "bajas_lesion_zona_ck" CHECK((tipo = 'lesion') = (zona is not null)),
	CONSTRAINT "bajas_recuperacion_ck" CHECK(estado = 'baja' or tipo = 'lesion'),
	CONSTRAINT "bajas_hasta_ck" CHECK(hasta >= desde),
	CONSTRAINT "bajas_alta_ck" CHECK(alta_en >= desde),
	CONSTRAINT "bajas_nota_ck" CHECK(length(nota) <= 120)
);
--> statement-breakpoint
CREATE INDEX `bajas_jugador_idx` ON `bajas` (`jugador_id`);