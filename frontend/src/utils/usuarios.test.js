import test from "node:test";
import assert from "node:assert/strict";
import { MIN_CLAVE, enviarUsuarios, mensajeError, validarClaveNueva, validarUsuarioNuevo } from "./usuarios.js";

const bueno = { usuario: "ana.perez", nombre: "Ana Pérez", rol: "operador", clave: "una-clave-larga" };

test("validarUsuarioNuevo acepta un usuario válido", () => {
  assert.equal(validarUsuarioNuevo(bueno), null);
  assert.equal(validarUsuarioNuevo({ ...bueno, rol: "admin" }), null);
});

test("validarUsuarioNuevo rechaza usuario con mayúsculas, espacios o largo fuera de 3 a 32", () => {
  for (const usuario of ["Ana", "ana perez", "an", "a".repeat(33), "ana@x", "", "ána"]) {
    assert.match(validarUsuarioNuevo({ ...bueno, usuario }) ?? "", /usuario/i, usuario);
  }
});

test("validarUsuarioNuevo rechaza nombre vacío o con caracteres de control", () => {
  assert.ok(validarUsuarioNuevo({ ...bueno, nombre: "  " }));
  assert.ok(validarUsuarioNuevo({ ...bueno, nombre: "a\nb" }));
  assert.ok(validarUsuarioNuevo({ ...bueno, nombre: "x".repeat(101) }));
});

test("validarUsuarioNuevo rechaza rol desconocido", () => {
  assert.match(validarUsuarioNuevo({ ...bueno, rol: "root" }) ?? "", /rol/i);
  assert.match(validarUsuarioNuevo({ ...bueno, rol: undefined }) ?? "", /rol/i);
});

test("validarUsuarioNuevo rechaza clave de menos de 10 caracteres", () => {
  assert.equal(MIN_CLAVE, 10);
  assert.match(validarUsuarioNuevo({ ...bueno, clave: "123456789" }) ?? "", /10/);
  assert.equal(validarUsuarioNuevo({ ...bueno, clave: "1234567890" }), null);
  assert.ok(validarUsuarioNuevo({ ...bueno, clave: undefined }));
});

test("validarClaveNueva: mínimo 10 y confirmación igual", () => {
  assert.equal(validarClaveNueva("una-clave-larga", "una-clave-larga"), null);
  assert.match(validarClaveNueva("corta", "corta") ?? "", /10/);
  assert.match(validarClaveNueva("una-clave-larga", "otra-clave-larga") ?? "", /no coinciden/i);
});

test("mensajeError traduce los códigos del servidor", () => {
  assert.match(mensajeError("ultimo_admin"), /administrador/i);
  assert.match(mensajeError("usuario_existe"), /ya existe/i);
  assert.match(mensajeError("clave_actual"), /actual/i);
  assert.match(mensajeError("clave_corta"), /10/);
  assert.match(mensajeError("nada_conocido", 500), /500/);
});

const resp = (status, cuerpo) => ({ status, ok: status >= 200 && status < 300, json: async () => cuerpo });

test("enviarUsuarios: éxito, error con código, 401 y red caída", async () => {
  let visto;
  const ok = await enviarUsuarios("/api/usuarios", "POST", { a: 1 }, async (url, op) => { visto = { url, op }; return resp(201, { usuario: "x" }); });
  assert.deepEqual([ok.ok, ok.datos], [true, { usuario: "x" }]);
  assert.equal(visto.op.method, "POST");
  assert.equal(visto.op.body, '{"a":1}');
  const dos = await enviarUsuarios("/api/usuarios/x", "PUT", {}, async () => resp(409, { error: "ultimo_admin" }));
  assert.deepEqual([dos.ok, /administrador/.test(dos.mensaje)], [false, true]);
  const tres = await enviarUsuarios("/api/usuarios/x", "PUT", {}, async () => resp(401, null));
  assert.match(tres.mensaje, /sesión/);
  const cuatro = await enviarUsuarios("/api/usuarios/x", "PUT", {}, async () => { throw new Error("x"); });
  assert.match(cuatro.mensaje, /conectar/);
  const cinco = await enviarUsuarios("/api/usuarios/x", "PUT", {}, async () => ({ status: 500, ok: false, json: async () => { throw new Error("x"); } }));
  assert.match(cinco.mensaje, /500/);
});

test("enviarUsuarios devuelve el código del servidor para que la pantalla ramifique", async () => {
  const a = await enviarUsuarios("/api/sesion/clave", "PUT", {}, async () => resp(400, { error: "clave_actual" }));
  assert.equal(a.codigo, "clave_actual");
  const b = await enviarUsuarios("/api/sesion/clave", "PUT", {}, async () => resp(204, null));
  assert.equal(b.codigo, null);
});

test("iniciales: primera y última palabra, y nunca vacío", async () => {
  const { iniciales } = await import("./usuarios.js");
  assert.deepEqual(["Ana María Paz", "turno.noche", " élida ", "", null].map(iniciales), ["AP", "T", "É", "?", "?"]);
});
