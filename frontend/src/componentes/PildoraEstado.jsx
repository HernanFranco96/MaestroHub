import { CheckCircle2, OctagonAlert, TriangleAlert } from "lucide-react";
import Etiqueta from "./Etiqueta.jsx";
import { ESTADOS_ALARMA } from "../utils/alarmasNoc.js";

const ICONOS = { abierto: OctagonAlert, reconocido: TriangleAlert, cerrado: CheckCircle2 };

// Estado de una alarma, igual en la lista y en los detalles. texto: más preciso que el nombre del estado, si se tiene.
export default function PildoraEstado({ estado, texto = null }) {
  const e = ESTADOS_ALARMA[estado];
  return e ? <Etiqueta tono={e.tono} icono={ICONOS[estado]}>{texto ?? e.texto}</Etiqueta> : <Etiqueta>sin dato</Etiqueta>;
}
