import test from "node:test";
import assert from "node:assert/strict";
import { EVENTO_SIN_SESION, pedirEscritura } from "../hooks/useApi.js";

// Sin navegador: se simulan fetch y window.dispatchEvent.
function simular(status) {
  const eventos = [];
  const original = { fetch: globalThis.fetch, window: globalThis.window };
  globalThis.window = { dispatchEvent: (e) => eventos.push(e.type) };
  globalThis.fetch = async () => ({ status, ok: status >= 200 && status < 300 });
  return { eventos, restaurar: () => { globalThis.fetch = original.fetch; globalThis.window = original.window; } };
}

test("pedirEscritura: un 401 avisa que no hay sesión y devuelve la respuesta", async () => {
  const s = simular(401);
  try {
    const res = await pedirEscritura("/api/x", { method: "POST" });
    assert.equal(res.status, 401);
    assert.deepEqual(s.eventos, [EVENTO_SIN_SESION]);
  } finally { s.restaurar(); }
});
test("pedirEscritura: otras respuestas no avisan", async () => {
  for (const status of [200, 404, 409, 500]) {
    const s = simular(status);
    try {
      const res = await pedirEscritura("/api/x", { method: "POST" });
      assert.equal(res.status, status);
      assert.deepEqual(s.eventos, []);
    } finally { s.restaurar(); }
  }
});
