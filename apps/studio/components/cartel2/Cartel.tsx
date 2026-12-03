import type { PeticionCartel } from "@/lib/cartel2/modelo";
import { CartelAlineacion } from "./CartelAlineacion";
import { CartelCampo } from "./CartelCampo";
import { CartelConvocatoria } from "./CartelConvocatoria";
import { CartelAnuncio } from "./CartelAnuncio";
import { CartelClasificacion } from "./CartelClasificacion";
import { CartelComunicado } from "./CartelComunicado";
import { CartelCronoloxia } from "./CartelCronoloxia";
import { CartelFichaxe } from "./CartelFichaxe";
import { CartelLoteria } from "./CartelLoteria";
import { CartelOnce } from "./CartelOnce";
import { CartelPartido } from "./CartelPartido";
import { CartelProximos } from "./CartelProximos";
import { CartelResultado } from "./CartelResultado";

/** El cartel de cualquier plantilla del motor nuevo. Lo usan la vista previa y la exportación. */
export function Cartel({ peticion }: { peticion: PeticionCartel }) {
  switch (peticion.plantilla) {
    case "partido":
      return (
        <CartelPartido
          datos={peticion.datos}
          composicion={peticion.composicion}
          formato={peticion.formato}
        />
      );
    case "resultado":
      return <CartelResultado datos={peticion.datos} />;
    case "cronoloxia":
      return <CartelCronoloxia datos={peticion.datos} historia={peticion.formato === "historia"} />;
    case "proximos":
      return <CartelProximos datos={peticion.datos} formato={peticion.formato} />;
    case "once":
      return <CartelOnce datos={peticion.datos} />;
    case "anuncio":
      return <CartelAnuncio datos={peticion.datos} />;
    case "clasificacion":
      return <CartelClasificacion datos={peticion.datos} />;
    case "campo":
      return <CartelCampo datos={peticion.datos} formato={peticion.formato} />;
    case "alineacion":
      return <CartelAlineacion datos={peticion.datos} />;
    case "convocatoria":
      return (
        <CartelConvocatoria datos={peticion.datos} historia={peticion.formato === "historia"} />
      );
    case "fichaxe":
      return <CartelFichaxe datos={peticion.datos} />;
    case "comunicado":
      return <CartelComunicado datos={peticion.datos} />;
    case "loteria":
      return <CartelLoteria datos={peticion.datos} />;
  }
}
