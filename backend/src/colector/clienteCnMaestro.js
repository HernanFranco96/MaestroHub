import https from "node:https";
import zlib from "node:zlib";
import { X509Certificate } from "node:crypto";

export class ErrorCnMaestro extends Error {
  // tipo: "certificado" | "login" | "http" | "timeout" | "formato"
  constructor(tipo, mensaje, extra = {}) {
    super(mensaje);
    this.name = "ErrorCnMaestro";
    this.tipo = tipo;
    Object.assign(this, extra);
  }
}

const esErrorDeCertificado = (e) =>
  e?.pinFallido ||
  (typeof e?.code === "string" &&
    (e.code.startsWith("ERR_TLS_CERT") || /CERT|SELF_SIGNED|UNABLE_TO_(GET|VERIFY)|HOSTNAME_MISMATCH/.test(e.code)));

export function crearCliente({ host, usuario, clave, certPem, timeoutMs = 25000 }) {
  const destino = new URL(`https://${host}`);
  const huella = new X509Certificate(certPem).fingerprint256;

  const agente = new https.Agent({
    ca: certPem,
    keepAlive: true,
    // El servidor presenta un certificado sobre una IP: no se valida el nombre,
    // se exige que el certificado sea exactamente el fijado.
    checkServerIdentity: (_nombre, cert) => {
      if (cert?.fingerprint256 !== huella) {
        const e = new Error("El certificado del servidor no coincide con el fijado");
        e.pinFallido = true;
        return e;
      }
      return undefined;
    },
  });

  let sesion = null; // { token, cookie }

  // Un solo plazo total que cubre conexión, encabezados y cuerpo.
  function pedir({ metodo, ruta, headers = {}, cuerpo }) {
    return new Promise((resolve, reject) => {
      let terminado = false;
      const fin = (fn, valor) => {
        if (terminado) return;
        terminado = true;
        clearTimeout(timer);
        fn(valor);
      };
      const req = https.request(
        {
          agent: agente,
          hostname: destino.hostname,
          port: destino.port || 443,
          method: metodo,
          path: ruta,
          headers: { "Accept-Encoding": "gzip", Accept: "application/json", ...headers },
        },
        (res) => {
          const trozos = [];
          let bytes = 0;
          res.on("data", (c) => { bytes += c.length; trozos.push(c); });
          res.on("error", (e) => fin(reject, traducir(e)));
          res.on("aborted", () => fin(reject, new ErrorCnMaestro("http", "Respuesta interrumpida")));
          res.on("end", () => {
            const crudo = Buffer.concat(trozos);
            const entregar = (buf) =>
              fin(resolve, { status: res.statusCode, headers: res.headers, texto: buf.toString("utf8"), bytes });
            if (res.headers["content-encoding"] === "gzip") {
              zlib.gunzip(crudo, (err, buf) =>
                err ? fin(reject, new ErrorCnMaestro("formato", "Cuerpo gzip inválido")) : entregar(buf));
            } else {
              entregar(crudo);
            }
          });
        },
      );
      const timer = setTimeout(() => {
        fin(reject, new ErrorCnMaestro("timeout", `Sin respuesta completa en ${timeoutMs} ms`));
        req.destroy();
      }, timeoutMs);
      req.on("error", (e) => fin(reject, traducir(e)));
      if (cuerpo) req.write(cuerpo);
      req.end();
    });
  }

  function traducir(e) {
    if (e instanceof ErrorCnMaestro) return e;
    if (esErrorDeCertificado(e)) return new ErrorCnMaestro("certificado", "Certificado del servidor no confiable o distinto del fijado");
    return new ErrorCnMaestro("http", `Error de red: ${e.code || e.message}`);
  }

  async function iniciarSesion() {
    const cuerpo = JSON.stringify({ username: usuario, password: clave });
    const r = await pedir({
      metodo: "POST",
      ruta: "/cn-srv/login",
      headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(cuerpo) },
      cuerpo,
    });
    if (r.status === 401 || r.status === 403) throw new ErrorCnMaestro("login", "Credenciales rechazadas por cnMaestro");
    if (r.status < 200 || r.status >= 300) throw new ErrorCnMaestro("http", `Login respondió HTTP ${r.status}`, { status: r.status });
    let token;
    try { token = JSON.parse(r.texto)?.token; } catch { /* se informa abajo */ }
    if (typeof token !== "string" || !token) throw new ErrorCnMaestro("login", "El login no devolvió token");
    const cookie = (r.headers["set-cookie"] || []).map((c) => c.split(";")[0]).join("; ");
    sesion = { token, cookie };
  }

  async function pedirDatos(campos) {
    const ruta = `/0/cn-srv/stats/devices?mode=ap&all=true&limit=0&fields=${encodeURIComponent(campos)}`;
    const headers = { Authorization: `Bearer ${sesion.token}` };
    if (sesion.cookie) headers.Cookie = sesion.cookie;
    return pedir({ metodo: "GET", ruta, headers });
  }

  async function consultar(campos) {
    const t0 = Date.now();
    if (!sesion) await iniciarSesion();
    let r = await pedirDatos(campos);
    if (r.status === 401 || r.status === 403) {
      sesion = null;
      await iniciarSesion(); // un solo reintento
      r = await pedirDatos(campos);
      if (r.status === 401 || r.status === 403) {
        sesion = null;
        throw new ErrorCnMaestro("login", "cnMaestro rechazó la sesión recién renovada");
      }
    }
    if (r.status < 200 || r.status >= 300) throw new ErrorCnMaestro("http", `HTTP ${r.status}`, { status: r.status });
    let json;
    try { json = JSON.parse(r.texto); } catch { throw new ErrorCnMaestro("formato", "La respuesta no es JSON"); }
    const equipos = json?.data?.devices;
    if (!Array.isArray(equipos)) throw new ErrorCnMaestro("formato", "La respuesta no trae data.devices como lista");
    return { equipos, ms: Date.now() - t0, bytesRed: r.bytes };
  }

  return { consultar };
}
