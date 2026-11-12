import test from "node:test";
import assert from "node:assert/strict";
import { segundosDeEspera, urlEntrar, volverSeguro } from "./sesion.js";

test("volverSeguro deja pasar solo rutas internas", () => {
  assert.equal(volverSeguro("/alarmas/x"), "/alarmas/x");
  assert.equal(volverSeguro("/ap/aa:bb?rango=24h#x"), "/ap/aa:bb?rango=24h#x");
  assert.equal(volverSeguro("//evil.com"), "/");
  assert.equal(volverSeguro("/\\evil.com"), "/");
  assert.equal(volverSeguro("https://x"), "/");
  assert.equal(volverSeguro("javascript:alert(1)"), "/");
  assert.equal(volverSeguro("alarmas"), "/");
  assert.equal(volverSeguro(""), "/");
  assert.equal(volverSeguro(null), "/");
  assert.equal(volverSeguro(undefined), "/");
  assert.equal(volverSeguro(42), "/");
});

test("volverSeguro no devuelve de vuelta la pantalla de entrar", () => {
  assert.equal(volverSeguro("/entrar"), "/");
  assert.equal(volverSeguro("/entrar?volver=/ahora"), "/");
});

test("urlEntrar codifica la ruta a la que volver", () => {
  assert.equal(urlEntrar("/alarmas/x?a=1"), "/entrar?volver=%2Falarmas%2Fx%3Fa%3D1");
  assert.equal(urlEntrar("/"), "/entrar");
  assert.equal(urlEntrar("/entrar"), "/entrar");
  assert.equal(urlEntrar("//evil.com"), "/entrar");
});

test("segundosDeEspera lee el cuerpo, luego la cabecera, y acota", () => {
  assert.equal(segundosDeEspera({ segundos: 30 }, null), 30);
  assert.equal(segundosDeEspera(null, "45"), 45);
  assert.equal(segundosDeEspera({ segundos: 0 }, "12"), 12);
  assert.equal(segundosDeEspera({ segundos: 29.2 }, null), 30);
  assert.equal(segundosDeEspera({}, null), 30);
  assert.equal(segundosDeEspera(null, "abc"), 30);
  assert.equal(segundosDeEspera({ segundos: 99999 }, null), 900);
});

test("volverSeguro rechaza caracteres de control, barra invertida y /entrar en cualquier caja", () => {
  assert.equal(volverSeguro("/\t/evil.com"), "/");
  assert.equal(volverSeguro("/\n/evil.com"), "/");
  assert.equal(volverSeguro("/a\u0000b"), "/");
  assert.equal(volverSeguro("/a\\b"), "/");
  assert.equal(volverSeguro("/ENTRAR"), "/");
  assert.equal(volverSeguro("/Entrar?volver=/x"), "/");
  assert.equal(volverSeguro("/entrarx"), "/entrarx");
});
