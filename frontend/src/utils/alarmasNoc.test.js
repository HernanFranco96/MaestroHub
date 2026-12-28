import test from "node:test";
import assert from "node:assert/strict";
import { ETIQUETA_GRAVEDAD, ETIQUETA_TIPO, ordenarActivas, textoClientes, textoClientesAp, textoDonde, textoEstado } from "./alarmasNoc.js";

const incidente = {
  id: "i1", alcance: "torre", torre: "Iglesia Adoración", nombre: "Iglesia Adoración", estado: "reconocido", apAfectados: 9, apTorre: 9,
  clientesAntes: 270, clientesAhora: 8, clientesPerdidos: 262, reconocidoPor: "ana", gravedad: "critica",
};
const cerrado = { id: "e1", alcance: "ap", torre: "Nahuel Huapi", nombre: "AP217", estado: "cerrado", clientesAntes: 12, clientesAhora: 12, reconocidoPor: null };
const sinReferencia = { id: "e2", alcance: "ap", torre: null, nombre: "AP9", estado: "abierto", clientesAntes: null, clientesAhora: 3 };

test("etiquetas de gravedad y tipo", () => {
  assert.deepEqual(ETIQUETA_GRAVEDAD, { critica: "Crítica", alta: "Alta", media: "Media", info: "Info" });
  assert.equal(ETIQUETA_TIPO.torre_sin_contacto, "Torre sin contacto (luz o enlace)");
  assert.equal(ETIQUETA_TIPO.toda_la_torre, "Toda la torre");
  assert.equal(ETIQUETA_TIPO.ap_sin_respuesta, "AP sin respuesta");
  assert.equal(ETIQUETA_TIPO.caida_clientes, "Caída de clientes");
});

test("textoEstado: activa sin reconocer, reconocida y cerrada", () => {
  assert.equal(textoEstado(sinReferencia), "Activa · sin reconocer");
  assert.equal(textoEstado(incidente), "Activa · reconocida");
  assert.equal(textoEstado(cerrado), "Cerrada · se recuperó");
  assert.equal(textoEstado({ ...cerrado, reconocidoPor: "luis" }), "Cerrada · luis");
});

test("textoEstado: una que se recuperó sola dice «se recuperó» aunque la hayan clasificado después", () => {
  const sola = { ...cerrado, cierre: "recuperado", reconocidoPor: "luis", clasificadoPor: "luis" };
  assert.equal(textoEstado(sola), "Cerrada · se recuperó · clasificada por luis");
  assert.equal(textoEstado({ ...sola, reconocidoPor: null, clasificadoPor: null }), "Cerrada · se recuperó");
  assert.equal(textoEstado({ ...cerrado, cierre: "operador", reconocidoPor: "ana", clasificadoPor: "ana" }), "Cerrada · ana");
  assert.equal(textoEstado({ ...cerrado, cierre: "operador", reconocidoPor: "ana", clasificadoPor: "luis" }), "Cerrada · ana · clasificada por luis");
  assert.equal(textoEstado({ ...cerrado, cierre: "operador" }), "Cerrada · por un operador");
  assert.equal(textoEstado({ ...cerrado, cierre: "sin_recuperacion" }), "Cerrada · sin recuperación");
  assert.equal(textoEstado({ ...cerrado, cierre: "unidad_borrada" }), "Cerrada · ya no existe en el sistema");
  assert.equal(textoEstado({ ...cerrado, cierre: "absorbido" }), "Cerrada · pasó a un incidente de red");
});

test("textoDonde: incidente de red sin «de M» aunque traiga un total viejo", () => {
  const red = { id: "r1", alcance: "red", nombre: "Toda la red", apAfectados: 40, apTorre: null, torre: null };
  assert.equal(textoDonde(red), "Toda la red · 40 AP");
  assert.equal(textoDonde({ ...red, apTorre: 9, nombre: "Posible falla de cnMaestro o de su enlace" }), "Toda la red · 40 AP");
});

test("textoDonde: sin apAfectados no muestra «undefined AP»", () => {
  const red = { alcance: "red", nombre: "Toda la red", torre: null };
  assert.equal(textoDonde(red), "Toda la red");
  assert.equal(textoDonde({ ...red, apAfectados: null }), "Toda la red");
  assert.equal(textoDonde({ alcance: "torre", nombre: "Iglesia Adoración" }), "Iglesia Adoración");
  assert.equal(textoDonde({ alcance: "torre", nombre: "Iglesia Adoración", apTorre: 9 }), "Iglesia Adoración");
  assert.equal(textoDonde({ alcance: "torre", nombre: "Iglesia Adoración", apAfectados: 0, apTorre: 9 }), "Iglesia Adoración · 0 de 9 AP");
});

test("textoClientes: antes y ahora, con ? si falta la referencia", () => {
  assert.equal(textoClientes(incidente), "270 → 8");
  assert.equal(textoClientes(sinReferencia), "? → 3");
  assert.equal(textoClientes({ clientesAntes: 4, clientesAhora: null }), "4 → ?");
});

test("textoDonde: incidente con AP de la torre, sin total, y evento", () => {
  assert.equal(textoDonde(incidente), "Iglesia Adoración · 9 de 9 AP");
  assert.equal(textoDonde({ ...incidente, apTorre: null }), "Iglesia Adoración · 9 AP");
  assert.equal(textoDonde(cerrado), "AP217 · Nahuel Huapi");
  assert.equal(textoDonde(sinReferencia), "AP9");
});

test("ordenarActivas: crítica antes que alta, más perdidos primero, null al final; no muta", () => {
  const v = [
    { id: "a", gravedad: "alta", clientesPerdidos: 50 },
    { id: "b", gravedad: "critica", clientesPerdidos: null },
    { id: "c", gravedad: "critica", clientesPerdidos: 10 },
    { id: "d", gravedad: "critica", clientesPerdidos: 200 },
    { id: "e", gravedad: "info", clientesPerdidos: 999 },
  ];
  const copia = [...v];
  assert.deepEqual(ordenarActivas(v).map((x) => x.id), ["d", "c", "b", "a", "e"]);
  assert.deepEqual(v, copia);
});

test("textoClientes: las cerradas con mínimo muestran la caída máxima", () => {
  assert.equal(textoClientes({ estado: "cerrado", clientesAntes: 371, clientesAhora: 371, clientesMin: 0 }), "371 → 0 (mín.)");
  assert.equal(textoClientes({ estado: "cerrado", clientesAntes: 12, clientesAhora: 12, clientesMin: null }), "12 → 12");
  assert.equal(textoClientes({ estado: "abierto", clientesAntes: 12, clientesAhora: 3, clientesMin: 0 }), "12 → 3");
});

test("textoClientesAp: el despliegue de cada AP usa su mínimo en las cerradas", () => {
  const ap = { antes: 40, ahora: 40, min: 2 };
  assert.equal(textoClientesAp({ estado: "cerrado" }, ap), "40 → 2 (mín.)");
  assert.equal(textoClientesAp({ estado: "cerrado" }, { ...ap, min: null }), "40 → 40");
  assert.equal(textoClientesAp({ estado: "abierto" }, ap), "40 → 40");
  assert.equal(textoClientesAp({ estado: "abierto" }, { antes: null, ahora: null }), "? → ?");
});

test("clientesDelAp: en un incidente usa el renglón del AP, nunca el total de la torre", async () => {
  const { clientesDelAp, vistaEsDelAp } = await import("./alarmasNoc.js");
  const torre = { alcance: "torre", estado: "abierto", clientesAntes: 262, clientesAhora: 0, aps: [{ eventoId: "a|1", antes: 33, ahora: 2 }] };
  assert.equal(clientesDelAp(torre, "a|1"), "33 → 2");
  assert.equal(clientesDelAp(torre, "b|1", { antes: 40, min: 5 }), "40 → 5");
  assert.equal(clientesDelAp({ alcance: "ap", estado: "abierto", clientesAntes: 38, clientesAhora: 21 }, "x"), "38 → 21");
  assert.equal(clientesDelAp(null, "x"), "sin dato → sin dato");
  assert.equal(vistaEsDelAp(torre), false);
  assert.equal(vistaEsDelAp(null), false);
});
test("diaDe: hoy, ayer (también al cambiar de mes) y la fecha", async () => {
  const { diaDe } = await import("./alarmasNoc.js");
  const ahora = new Date(2026, 2, 1, 0, 30).getTime();
  assert.equal(diaDe(new Date(2026, 2, 1, 0, 1).getTime(), ahora), "Hoy");
  assert.equal(diaDe(new Date(2026, 1, 28, 23, 59).getTime(), ahora), "Ayer");
  assert.equal(diaDe(new Date(2026, 1, 27, 12, 0).getTime(), ahora), "27/02/2026");
  assert.equal(diaDe(null, ahora), "Sin fecha");
});
