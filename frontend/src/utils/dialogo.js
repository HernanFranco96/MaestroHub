// Abre un <dialog> nativo en modo modal y devuelve la función de limpieza. El evento "close" se despacha de forma
// asincrónica: si la limpieza (p. ej. StrictMode: monta, desmonta, vuelve a montar) llama a close(), ese evento llega
// cuando el cuadro ya se reabrió y cerraría el recién abierto. Un "close" con el cuadro abierto es siempre viejo (un
// cierre real lo deja cerrado), así que se ignora; y la limpieza quita el oyente por si el cuadro no se reabre.
export function abrirModal(dialogo, alCierre) {
  if (!dialogo) return () => {};
  const oyente = () => { if (!dialogo.open) alCierre(); };
  dialogo.addEventListener("close", oyente);
  if (!dialogo.open) dialogo.showModal();
  return () => {
    dialogo.removeEventListener("close", oyente);
    if (dialogo.open) dialogo.close();
  };
}
