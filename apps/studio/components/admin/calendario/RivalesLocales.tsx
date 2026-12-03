"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/foundation/Button";
import { Dialog } from "@/components/ui/foundation/Dialog";
import { Field, Select } from "@/components/ui/foundation/Fields";
import {
  cargarPantallaEquipos, crearRivalLocal, inscribirEquipo, quitarEquipoDeCompeticion,
} from "@/lib/server/acciones/equipos";
import type { Resultado } from "@/lib/resultado";

export default function RivalesLocales({ competicion, categoria, cerrar, actualizado }: {
  competicion: { id: string; nombre: string };
  categoria: string;
  cerrar: () => void;
  actualizado: () => void;
}) {
  const [lista, setLista] = useState<Awaited<ReturnType<typeof cargarPantallaEquipos>>>();
  const [seleccion, setSeleccion] = useState("");
  const [nombre, setNombre] = useState("");
  const [error, setError] = useState("");
  const [pendiente, setPendiente] = useState(false);
  const enCurso = useRef(false);
  useEffect(() => {
    let vigente = true;
    cargarPantallaEquipos(categoria, competicion.id).then(
      (datos) => { if (vigente) setLista(datos); },
      () => { if (vigente) setError("No se pudieron cargar los rivales."); },
    );
    return () => { vigente = false; };
  }, [categoria, competicion.id]);

  async function guardar(operacion: () => Promise<Resultado<null>>) {
    if (enCurso.current) return;
    enCurso.current = true;
    setPendiente(true);
    setError("");
    try {
      const resultado = await operacion();
      if (!resultado.ok) return setError(resultado.error);
      actualizado();
      cerrar();
    } catch {
      setError("No se pudo completar la operación.");
    } finally {
      enCurso.current = false;
      setPendiente(false);
    }
  }
  const inscrito = lista?.inscritos.some((e) => e.id === seleccion);
  return (
    <Dialog open onClose={cerrar} pending={pendiente} title={`Rivales de ${competicion.nombre}`}>
      <fieldset disabled={pendiente}>
        <legend>Rival existente</legend>
        <Select label="Rival" value={seleccion} onChange={(e) => setSeleccion(e.target.value)}>
          <option value="">Elige un rival</option>
          {lista?.todos.filter((e) => !e.es_propio).map((e) => (
            <option key={e.id} value={e.id}>{e.nombre}{lista.inscritos.some((i) => i.id === e.id) ? " · inscrito" : ""}</option>
          ))}
        </Select>
        <Button disabled={!seleccion} variant={inscrito ? "danger" : "secondary"}
          onClick={() => void guardar(() => (inscrito ? quitarEquipoDeCompeticion : inscribirEquipo)(competicion.id, seleccion))}>
          {inscrito ? "Quitar de la competición" : "Inscribir rival"}
        </Button>
      </fieldset>
      <fieldset disabled={pendiente}>
        <legend>Nuevo rival</legend>
        <Field label="Nombre del rival" value={nombre} onChange={(e) => setNombre(e.target.value)} />
        <Button disabled={!nombre.trim()} onClick={() => void guardar(() => crearRivalLocal(competicion.id, nombre))}>
          Crear e inscribir rival
        </Button>
      </fieldset>
      {error && <p role="alert">{error}</p>}
    </Dialog>
  );
}
