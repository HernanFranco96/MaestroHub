import { test, after } from "node:test";
import assert from "node:assert/strict";
import https from "node:https";
import fs from "node:fs";
import zlib from "node:zlib";
import { crearCliente, ErrorCnMaestro } from "../src/colector/clienteCnMaestro.js";

const leer = (n) => fs.readFileSync(new URL(`./fixtures/${n}`, import.meta.url));
const certPrueba = leer("cert-prueba.pem");
const servidores = [];

// Levanta un servidor HTTPS local. `manejador(req, res, estado)` atiende cada pedido.
async function levantar(manejador, base = "cert-prueba") {
  const estado = { logins: 0, datos: 0, bytesBody: 0, headersDatos: [], urls: [] };
  const srv = https.createServer({ key: leer(`${base}.key`), cert: leer(`${base}.pem`) }, (req, res) => {
    const trozos = [];
    req.on("data", (c) => { estado.bytesBody += c.length; trozos.push(c); });
    req.on("end", () => manejador(req, res, estado, Buffer.concat(trozos).toString()));
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  servidores.push(srv);
  return { host: `127.0.0.1:${srv.address().port}`, estado };
}
after(() => { for (const s of servidores) { s.closeAllConnections?.(); s.close(); } });

const loginOk = (res) => {
  res.setHeader("Set-Cookie", ["sid=abc; Path=/; HttpOnly"]);
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify({ token: "tok123" }));
};
const enviarGzip = (res, obj) => {
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Content-Encoding", "gzip");
  res.end(zlib.gzipSync(JSON.stringify(obj)));
};
const normal = (req, res, st) => {
  if (req.url === "/cn-srv/login") { st.logins++; return loginOk(res); }
  st.datos++;
  st.headersDatos.push(req.headers);
  st.urls.push(req.url);
  enviarGzip(res, { data: { devices: [{ mac: "AA", online: true }, { mac: "BB", online: false }] } });
};
const cliente = (host, extra = {}) => crearCliente({ host, usuario: "u", clave: "c", certPem: certPrueba, ...extra });

test("consulta_ok", async () => {
  const { host, estado } = await levantar(normal);
  const r = await cliente(host).consultar("mac,online");
  assert.equal(r.equipos.length, 2);
  assert.equal(r.equipos[0].mac, "AA");
  assert.ok(r.ms >= 0);
  assert.ok(r.bytesRed > 0);
  assert.match(estado.urls[0], /^\/0\/cn-srv\/stats\/devices\?mode=ap&all=true&limit=0&fields=mac%2Conline$/);
  assert.equal(estado.headersDatos[0].authorization, "Bearer tok123");
  assert.match(estado.headersDatos[0].cookie, /sid=abc/);
  assert.match(estado.headersDatos[0]["accept-encoding"], /gzip/);
});

test("certificado_distinto_no_envia_clave", async () => {
  const { host, estado } = await levantar(normal, "cert-otro");
  await assert.rejects(cliente(host).consultar("mac"), (e) => {
    assert.ok(e instanceof ErrorCnMaestro);
    assert.equal(e.tipo, "certificado");
    return true;
  });
  assert.equal(estado.bytesBody, 0);
  assert.equal(estado.logins, 0);
});

test("reintenta_login_tras_401", async () => {
  let rechazos = 0;
  const { host, estado } = await levantar((req, res, st, b) => {
    if (req.url === "/cn-srv/login") { st.logins++; return loginOk(res); }
    st.datos++;
    if (rechazos++ === 0) { res.statusCode = 401; return res.end("{}"); }
    enviarGzip(res, { data: { devices: [] } });
  });
  const r = await cliente(host).consultar("mac");
  assert.deepEqual(r.equipos, []);
  assert.equal(estado.logins, 2);
  assert.equal(estado.datos, 2);
});

test("un_solo_reintento_si_sigue_401", async () => {
  const { host, estado } = await levantar((req, res, st) => {
    if (req.url === "/cn-srv/login") { st.logins++; return loginOk(res); }
    st.datos++;
    res.statusCode = 401; res.end("{}");
  });
  await assert.rejects(cliente(host).consultar("mac"), (e) => e.tipo === "login");
  assert.equal(estado.datos, 2);
  assert.equal(estado.logins, 2);
});

test("no_relogin_si_sesion_valida", async () => {
  const { host, estado } = await levantar(normal);
  const c = cliente(host);
  await c.consultar("mac");
  await c.consultar("mac");
  assert.equal(estado.logins, 1);
  assert.equal(estado.datos, 2);
});

test("respuesta_sin_lista", async () => {
  const { host } = await levantar((req, res, st) => {
    if (req.url === "/cn-srv/login") return loginOk(res);
    enviarGzip(res, { data: {} });
  });
  await assert.rejects(cliente(host).consultar("mac"), (e) => e.tipo === "formato");
});

test("timeout_cubre_el_cuerpo", async () => {
  const { host } = await levantar((req, res, st) => {
    if (req.url === "/cn-srv/login") return loginOk(res);
    res.writeHead(200, { "Content-Type": "application/json" });
    res.write('{"data":{"devices":[');
    // nunca termina
  });
  const t0 = Date.now();
  await assert.rejects(cliente(host, { timeoutMs: 400 }).consultar("mac"), (e) => e.tipo === "timeout");
  assert.ok(Date.now() - t0 < 3000);
});

test("error_http_y_login_rechazado", async () => {
  const { host } = await levantar((req, res) => {
    if (req.url === "/cn-srv/login") { res.statusCode = 401; return res.end("{}"); }
    res.statusCode = 500; res.end("x");
  });
  await assert.rejects(cliente(host).consultar("mac"), (e) => e.tipo === "login");
  const { host: h2 } = await levantar((req, res, st) => {
    if (req.url === "/cn-srv/login") return loginOk(res);
    res.statusCode = 503; res.end("x");
  });
  await assert.rejects(cliente(h2).consultar("mac"), (e) => e.tipo === "http");
});
