import test from "node:test";
import assert from "node:assert/strict";
import { nombreRuta, paginasDe, seccionDe } from "./rutas.js";
import { tituloPestana } from "./avisos.js";

test("nombre de cada pantalla", () => {
  const casos = { "/": "Ahora", "/aps": "APs", "/aps/": "APs", "/ajustes/usuarios": "Usuarios", "/alarmas/x%7C1": "Alarma", "/ap/AA": "AP", "/cuenta": "Mi cuenta", "/nada": null };
  for (const [r, n] of Object.entries(casos)) assert.equal(nombreRuta(r), n, r);
});
test("el operador no ve las pantallas de administrador", () => {
  assert.ok(!paginasDe("operador").some((p) => p.a.startsWith("/ajustes")));
  assert.ok(paginasDe("admin").some((p) => p.a === "/ajustes/usuarios"));
});
test("título de la pestaña con pantalla y contador", () => {
  assert.equal(tituloPestana(0, "APs"), "APs · Vigía");
  assert.equal(tituloPestana(3, "APs"), "(3) APs · Vigía");
  assert.equal(tituloPestana(3), "(3) Alarmas · Vigía");
  assert.equal(tituloPestana(0), "Vigía");
});
test("los detalles marcan su pantalla en el menú", () => {
  assert.deepEqual(["/incidentes/x", "/ap/AA", "/aps", "/"].map(seccionDe), ["/alarmas", "/aps", null, null]);
});
