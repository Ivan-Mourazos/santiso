/** Día («domingo, 15 nov») y hora («16:00») de un partido; sin fecha, «Fecha por confirmar». */
export function fechaPartido(fecha: string | null) {
  if (!fecha) return { dia: "Fecha por confirmar", hora: "" };
  const f = new Date(fecha);
  if (Number.isNaN(f.getTime())) return { dia: "Fecha por confirmar", hora: "" };
  return {
    dia: f.toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "short" }),
    hora: fecha.includes("T") ? fecha.slice(11, 16) : "",
  };
}

const diaPrevisto = new Intl.DateTimeFormat("es-ES", {
  weekday: "short",
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

export function fechaPrevista(fecha: string | null | undefined) {
  if (!fecha) return null;
  const dia = new Date(`${fecha.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(dia.getTime())) return null;
  const hora = fecha.slice(11, 16);
  const texto = diaPrevisto.format(dia).replaceAll(".", "").replace(",", "");
  return `Previsto: ${texto}${hora ? `, ${hora}` : ""}`;
}

const diaCortoFormato = new Intl.DateTimeFormat("es-ES", {
  weekday: "long",
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

const fechaSinSemana = new Intl.DateTimeFormat("es-ES", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

/** Día de un partido para la interfaz, en castellano: «Martes 8 dic». Sin fecha, "". */
export function diaCorto(
  fecha: string | null | undefined,
  formato: "partido" | "fecha" = "partido",
) {
  if (!fecha) return "";
  const dia = new Date(`${fecha.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(dia.getTime())) return "";
  if (formato === "fecha") {
    const anio = dia.getUTCFullYear();
    return (
      fechaSinSemana.format(dia).replaceAll(".", "") +
      (anio === new Date().getFullYear() ? "" : " " + anio)
    );
  }
  const texto = diaCortoFormato.format(dia).replaceAll(".", "").replace(",", "");
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}
