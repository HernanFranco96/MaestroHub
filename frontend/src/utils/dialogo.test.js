import test from "node:test";
import assert from "node:assert/strict";
import { abrirModal, clicFuera } from "./dialogo.js";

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

// Clic simulado sobre el <dialog>: coordenadas respecto de un cuadro de (100,100) a (300,200).
const conRect = (d) => { d.getBoundingClientRect = () => ({ left: 100, right: 300, top: 100, bottom: 200 }); return d; };
const clic = (d, x, y, hijo = null) => {
  const ev = Object.assign(new Event("click"), { clientX: x, clientY: y });
  if (hijo) Object.defineProperty(ev, "target", { value: hijo }); // clic sobre un elemento interno
  d.dispatchEvent(ev);
};

test("clicFuera distingue el fondo del interior del cuadro", () => {
  const r = { left: 100, right: 300, top: 100, bottom: 200 };
  assert.equal(clicFuera({ clientX: 50, clientY: 150 }, r), true);
  assert.equal(clicFuera({ clientX: 150, clientY: 250 }, r), true);
  assert.equal(clicFuera({ clientX: 150, clientY: 150 }, r), false);
});

test("un clic en el fondo cierra el cuadro; uno en el relleno interno no", async () => {
  const d = conRect(falso());
  let n = 0;
  abrirModal(d, () => { n += 1; });
  clic(d, 150, 150); // dentro (relleno del propio <dialog>)
  await esperar();
  assert.equal(d.open, true);
  clic(d, 20, 20); // fondo
  await esperar();
  assert.equal(d.open, false);
  assert.equal(n, 1);
});

test("un clic en un hijo, o sin coordenadas (teclado), no cierra", async () => {
  const d = conRect(falso());
  abrirModal(d, () => {});
  clic(d, 20, 20, {}); // target distinto del cuadro
  clic(d, 0, 0); // Enter sobre un botón
  await esperar();
  assert.equal(d.open, true);
});

test("con alFondo, el clic en el fondo lo delega y no cierra por su cuenta", async () => {
  const d = conRect(falso());
  let n = 0;
  abrirModal(d, () => {}, () => { n += 1; });
  clic(d, 20, 20);
  await esperar();
  assert.equal(n, 1);
  assert.equal(d.open, true);
});

const apretar = (d, x, y) => d.dispatchEvent(Object.assign(new Event("pointerdown"), { clientX: x, clientY: y }));

test("apretar dentro y soltar sobre el fondo (arrastre de selección) no cierra; apretar y soltar en el fondo sí", async () => {
  const d = conRect(falso());
  abrirModal(d, () => {});
  apretar(d, 150, 150);
  clic(d, 20, 20);
  await esperar();
  assert.equal(d.open, true);
  apretar(d, 20, 20);
  clic(d, 20, 20);
  await esperar();
  assert.equal(d.open, false);
});
