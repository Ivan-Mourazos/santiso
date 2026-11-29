import { hoyLocal } from "@/lib/jornada/semana";
import { crearInformeMultas, nombreInformeMultas } from "@/lib/multas/informe";
import { ESTADOS_INFORME_MULTAS } from "@/lib/multas/modelo";
import { respuestaSinSesion } from "@/lib/server/acceso/sesion";
import { leerInformeMultas } from "@/lib/server/lecturas-multas";
import { renderizarPdfMultas } from "@/lib/server/pdf-multas";

export async function GET(request: Request) {
  const sinSesion = await respuestaSinSesion();
  if (sinSesion) return sinSesion;

  const parametros = new URL(request.url).searchParams;
  const estados = parametros.getAll("estado");
  const botes = parametros.getAll("bote");
  const estado = ESTADOS_INFORME_MULTAS.find((valor) => valor === (estados[0] ?? "pendientes"));
  const bote = botes[0] ?? "0";
  if (!estado || estados.length > 1 || botes.length > 1 || (bote !== "0" && bote !== "1")) {
    return Response.json(
      { error: "El estado o la opción del bote no son válidos." },
      { status: 400 },
    );
  }

  try {
    const incluirBote = bote === "1";
    const datos = await leerInformeMultas(incluirBote);
    const fecha = hoyLocal();
    const informe = crearInformeMultas(datos, estado, incluirBote, fecha);
    const pdf = await renderizarPdfMultas(informe);
    return new Response(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Cache-Control": "private, no-store",
        "Content-Disposition": `attachment; filename="${nombreInformeMultas(informe.temporada, estado, fecha)}"`,
      },
    });
  } catch (error) {
    console.error("renderizarPdfMultas", error);
    return Response.json({ error: "No se pudo generar el PDF de multas." }, { status: 500 });
  }
}
