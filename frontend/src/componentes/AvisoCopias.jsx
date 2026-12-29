import { useEffect } from "react";
import { Link } from "react-router-dom";
import { DatabaseBackup } from "lucide-react";
import { useApi } from "../hooks/useApi.js";
import { estadoCopias } from "../utils/copias.js";

const CADA_MS = 30 * 60000;

// Franja para administradores, en todas las pantallas, cuando la copia de la base falló o está atrasada. Si no se puede
// consultar no dice nada: de la conexión ya avisa la barra de frescura.
export default function AvisoCopias() {
  const { datos, reintentar } = useApi("/api/copias", { conservar: true });
  useEffect(() => {
    const id = setInterval(reintentar, CADA_MS);
    return () => clearInterval(id);
  }, [reintentar]);
  const e = estadoCopias(datos);
  if (!e?.aviso) return null;
  const color = e.tono === "critico" ? "border-critico bg-critico-fondo text-critico-texto" : "border-atencion bg-atencion-fondo text-atencion-texto";
  return (
    <p role="status" className={`flex flex-wrap items-center gap-x-2 border-b px-4 py-1.5 text-sm font-medium ${color}`}>
      <DatabaseBackup aria-hidden="true" size={16} className="shrink-0" />{e.aviso}
      <Link to="/ajustes" className="underline underline-offset-2">Ver en Ajustes</Link>
    </p>
  );
}
