import { useId, useState } from "react";
import { Eye, EyeOff } from "lucide-react";

// Campo con etiqueta visible y error propio con role="alert" (enlazado con aria-describedby).
// Si es una contraseña suma un botón para verla y avisa si Bloq Mayús está activado. Al enviar (disabled) se vuelve a ocultar.
export default function CampoTexto({ etiqueta, error, className = "", claseCampo = "", type = "text", ...resto }) {
  const propio = useId();
  const id = resto.id ?? propio;
  const esClave = type === "password";
  const [visible, setVisible] = useState(false);
  const [mayusculas, setMayusculas] = useState(false);
  if (visible && resto.disabled) setVisible(false);
  // El autocompletado del navegador manda eventos de teclado sin getModifierState.
  const mirar = (e) => setMayusculas(e.getModifierState?.("CapsLock") === true);
  return (
    <div className={className}>
      <label htmlFor={id} className="block text-sm font-medium">{etiqueta}</label>
      <div className="relative mt-1">
        <input
          aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-e` : undefined}
          className={`block w-full campo ${esClave ? "pr-11" : ""} ${error ? "border-critico" : ""} ${claseCampo}`}
          {...(esClave && { onKeyDown: mirar, onKeyUp: mirar, onBlur: () => setMayusculas(false) })}
          {...resto} id={id} type={esClave && visible ? "text" : type}
        />
        {esClave && (
          <button type="button" aria-label={visible ? "Ocultar contraseña" : "Mostrar contraseña"} aria-controls={id} disabled={resto.disabled} onClick={() => setVisible(!visible)}
            className="absolute inset-y-0 right-0 inline-flex w-11 items-center justify-center rounded-lg text-secundario hover:text-texto">
            {visible ? <EyeOff aria-hidden="true" size={18} /> : <Eye aria-hidden="true" size={18} />}
          </button>
        )}
      </div>
      {mayusculas && <p role="status" className="mt-1 text-sm text-atencion-texto">Bloq Mayús está activado.</p>}
      {error && <p id={`${id}-e`} role="alert" className="mt-1 text-sm text-critico-texto">{error}</p>}
    </div>
  );
}
