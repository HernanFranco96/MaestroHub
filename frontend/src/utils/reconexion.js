// Mantiene viva la conexión del socket. Ante un corte de red socket.io reintenta solo (`socket.active`), pero si es el
// servidor quien rechaza el apretón (p. ej. "error_interno": la base no respondió) o corta, se rinde: ahí se reconecta acá,
// con espera de 1 s que se duplica hasta 30 s. Sin sesión ("sin_sesion" o "sesion_vencida") no se reconecta: se avisa y la
// interfaz lleva a /entrar. Devuelve la función que cancela lo pendiente. Temporizadores inyectables para probarlo.
const PRIMERA_MS = 1000;
const MAXIMA_MS = 30000;

export function vigilarConexion(socket, { alCaer, alSinSesion, poner = setTimeout, quitar = clearTimeout }) {
  let id = null;
  let intentos = 0;
  let terminado = false;

  const cancelar = () => {
    if (id !== null) quitar(id);
    id = null;
  };
  const reconectar = () => {
    if (terminado || id !== null) return;
    id = poner(() => { id = null; socket.connect(); }, Math.min(MAXIMA_MS, PRIMERA_MS * 2 ** intentos));
    intentos += 1;
  };
  const sinSesion = () => {
    if (terminado) return;
    terminado = true;
    cancelar();
    alCaer();
    socket.disconnect();
    alSinSesion();
  };

  socket.on("connect", () => { intentos = 0; cancelar(); });
  socket.on("connect_error", (err) => {
    if (err?.message === "sin_sesion") { sinSesion(); return; }
    alCaer();
    if (!socket.active) reconectar();
  });
  socket.on("disconnect", (motivo) => {
    alCaer();
    if (motivo === "io server disconnect") reconectar();
  });
  socket.on("sesion_vencida", sinSesion);

  return () => { terminado = true; cancelar(); };
}
