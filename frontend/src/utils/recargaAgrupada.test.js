import test from "node:test";
import assert from "node:assert/strict";
import { crearRecargaAgrupada } from "./recargaAgrupada.js";

// Reloj falso: guarda el temporizador pendiente y lo dispara a mano.
function reloj() {
  const r = { pendientes: new Map(), id: 0 };
  r.poner = (fn, ms) => { r.id += 1; r.pendientes.set(r.id, { fn, ms }); return r.id; };
  r.quitar = (id) => r.pendientes.delete(id);
  r.disparar = () => { for (const [id, t] of [...r.pendientes]) { r.pendientes.delete(id); t.fn(); } };
  return r;
}

test("muchas llamadas seguidas dan una sola recarga tras la espera", () => {
  const r = reloj();
  let n = 0;
  const g = crearRecargaAgrupada(() => { n += 1; }, 3000, r.poner, r.quitar);
  for (let i = 0; i < 50; i++) g.pedir();
  assert.equal(n, 0);
  assert.equal(r.pendientes.size, 1);
  assert.equal([...r.pendientes.values()][0].ms, 3000);
  r.disparar();
  assert.equal(n, 1);
});
test("despues de recargar, una nueva llamada arma otra espera", () => {
  const r = reloj();
  let n = 0;
  const g = crearRecargaAgrupada(() => { n += 1; }, 3000, r.poner, r.quitar);
  g.pedir(); r.disparar(); g.pedir(); r.disparar();
  assert.equal(n, 2);
});
test("cancelar descarta la recarga pendiente", () => {
  const r = reloj();
  let n = 0;
  const g = crearRecargaAgrupada(() => { n += 1; }, 3000, r.poner, r.quitar);
  g.pedir(); g.cancelar(); r.disparar();
  assert.equal(n, 0);
  assert.equal(r.pendientes.size, 0);
});
