import { CheckCircle2, HelpCircle, Siren, WifiOff } from "lucide-react";
import Etiqueta from "./Etiqueta.jsx";
import { ESTADOS_AP } from "../utils/aps.js";

const TEXTO = Object.fromEntries(ESTADOS_AP.map((e) => [e.clave, e.texto]));
const ESTILO = {
  alarma: { tono: "critico", icono: Siren },
  sin_contacto: { tono: "atencion", icono: WifiOff },
  en_linea: { tono: "normal", icono: CheckCircle2 },
  sin_datos: { tono: "neutro", icono: HelpCircle },
};

// Estado operativo de un AP (el de /api/aps), igual en la lista APs y en la ficha: ícono y texto, nunca solo color.
// `detalle` se agrega al texto (p. ej. «desde 13:50»).
export default function EstadoApNoc({ estado, detalle = null }) {
  const clave = ESTILO[estado] ? estado : "sin_datos";
  const e = ESTILO[clave];
  return <Etiqueta tono={e.tono} icono={e.icono}>{TEXTO[clave]}{detalle ? ` ${detalle}` : ""}</Etiqueta>;
}
