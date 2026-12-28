import { useId } from "react";

// Campo con etiqueta visible y error propio con role="alert" (enlazado con aria-describedby).
export default function CampoTexto({ etiqueta, error, className = "", ...resto }) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className="block text-sm font-medium">{etiqueta}</label>
      <input
        id={id} aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-e` : undefined}
        className={`mt-1 block w-full campo ${error ? "border-critico" : ""}`}
        {...resto}
      />
      {error && <p id={`${id}-e`} role="alert" className="mt-1 text-sm text-critico-texto">{error}</p>}
    </div>
  );
}
