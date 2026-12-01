// Abre un <dialog> nativo en modo modal y devuelve la función de limpieza. El evento "close" se despacha de forma
// asincrónica: si la limpieza (p. ej. StrictMode: monta, desmonta, vuelve a montar) llama a close(), ese evento llega
// cuando el cuadro ya se reabrió y cerraría el recién abierto. Un "close" con el cuadro abierto es siempre viejo (un
// cierre real lo deja cerrado), así que se ignora; y la limpieza quita el oyente por si el cuadro no se reabre.
//
// Un clic en el fondo (fuera del cuadro) lo cierra: llama a `alFondo` si se pasa (para respetar un «ocupado») y, si no,
// cierra el cuadro directamente.
export const clicFuera = (ev, rect) =>
  ev.clientX < rect.left || ev.clientX > rect.right || ev.clientY < rect.top || ev.clientY > rect.bottom;

export function abrirModal(dialogo, alCierre, alFondo = null) {
  if (!dialogo) return () => {};
  const oyente = () => { if (!dialogo.open) alCierre(); };
  // Con el cuadro modal, un clic en el fondo llega con target = el propio <dialog>; el relleno interno también, de ahí el
  // control por coordenadas. Un clic sin coordenadas (teclado: Enter sobre un botón) nunca cuenta como «fuera».
  // El clic solo cuenta si también el botón se apretó en el fondo: un arrastre que empezó dentro (seleccionar texto) y se
  // soltó sobre el fondo no cierra. Sin pointerdown previo (teclado) se decide solo por el clic.
  let apretoFuera = null;
  const abajo = (ev) => {
    apretoFuera = ev.target === dialogo && clicFuera(ev, dialogo.getBoundingClientRect());
  };
  const clic = (ev) => {
    const aprieteFuera = apretoFuera;
    apretoFuera = null;
    if (aprieteFuera === false) return;
    if (ev.target !== dialogo || (ev.clientX === 0 && ev.clientY === 0)) return;
    if (!clicFuera(ev, dialogo.getBoundingClientRect())) return;
    if (alFondo) alFondo(); else dialogo.close();
  };
  dialogo.addEventListener("close", oyente);
  dialogo.addEventListener("pointerdown", abajo);
  dialogo.addEventListener("click", clic);
  if (!dialogo.open) dialogo.showModal();
  return () => {
    dialogo.removeEventListener("close", oyente);
    dialogo.removeEventListener("pointerdown", abajo);
    dialogo.removeEventListener("click", clic);
    if (dialogo.open) dialogo.close();
  };
}
