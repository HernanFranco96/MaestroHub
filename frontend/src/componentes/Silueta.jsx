// Silueta de la pantalla mientras carga: reserva el lugar para que el contenido no salte. Aparece con una demora corta
// (ver .silueta en index.css) para no destellar cuando la respuesta es inmediata.
export default function Silueta({ titulo = false, cifras = 0, filas = 6 }) {
  return (
    <div role="status" className="silueta">
      <span className="solo-lector">Cargando</span>
      <div aria-hidden="true" className="space-y-4">
        {titulo && <div className="h-8 w-48 rounded-lg bg-borde" />}
        {cifras > 0 && (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {Array.from({ length: cifras }, (_, i) => <div key={i} className="h-20 rounded-xl bg-borde" />)}
          </div>
        )}
        <div className="tarjeta space-y-3 p-4">
          {Array.from({ length: filas }, (_, i) => <div key={i} className="h-5 rounded bg-borde" style={{ width: `${92 - (i % 3) * 14}%` }} />)}
        </div>
      </div>
    </div>
  );
}
