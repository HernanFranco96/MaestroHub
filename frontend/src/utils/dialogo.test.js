import test from "node:test";
import assert from "node:assert/strict";
import { abrirModal } from "./dialogo.js";

// <dialog> simulado: el evento "close" se despacha en una microtarea posterior, como en el navegador.
function falso() {
  const d = new EventTarget();
  d.open = false;
  d.showModal = () => { d.open = true; };
  d.close = () => { d.open = false; queueMicrotask(() => d.dispatchEvent(new Event("close"))); };
  return d;
}
const esperar = () => new Promise((r) => setTimeout(r, 0));

test("abre en modo modal y un cierre del usuario llega al llamador", async () => {
  const d = falso();
  let n = 0;
  abrirModal(d, () => { n += 1; });
  assert.equal(d.open, true);
  d.close(); // Esc
  await esperar();
  assert.equal(n, 1);
});

test("StrictMode: monta, limpia y vuelve a montar sin que el cierre de la limpieza cierre el cuadro", async () => {
  const d = falso();
  let n = 0;
  const alCierre = () => { n += 1; };
  const limpiar1 = abrirModal(d, alCierre);
  limpiar1(); // desmontaje simulado
  const limpiar2 = abrirModal(d, alCierre); // segundo montaje
  await esperar(); // llega el evento "close" encolado por la limpieza
  assert.equal(n, 0, "el cierre de la limpieza no debe llamar a alCerrar");
  assert.equal(d.open, true);
  limpiar2();
  await esperar();
  assert.equal(n, 0);
  assert.equal(d.open, false);
});

test("sin elemento no falla", () => {
  assert.doesNotThrow(() => abrirModal(null, () => {})());
});
