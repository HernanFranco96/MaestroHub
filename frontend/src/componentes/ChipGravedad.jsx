import { ETIQUETA_GRAVEDAD } from "../utils/alarmasNoc.js";

// Clases completas (Tailwind no ve nombres armados con texto). El texto siempre va: el color solo no alcanza.
const CLASES = {
  critica: "border-g-critica bg-g-critica-fondo text-g-critica-texto",
  alta: "border-g-alta bg-g-alta-fondo text-g-alta-texto",
  media: "border-g-media bg-g-media-fondo text-g-media-texto",
  info: "border-g-info bg-g-info-fondo text-g-info-texto",
};

export default function ChipGravedad({ gravedad }) {
  const clave = gravedad in CLASES ? gravedad : "info";
  return <span className={`inline-flex items-center rounded border px-2 py-0.5 text-xs font-semibold ${CLASES[clave]}`}>{ETIQUETA_GRAVEDAD[clave]}</span>;
}
