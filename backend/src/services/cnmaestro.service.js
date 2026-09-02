// ./src/services/cnmaestro.service.js
import logger from "../lib/logger.js";

const CAMPOS_DEFAULT = [
    "tid", "nid", "mac", "pmac", "eType", "mode", "loc", "sys.online",
    "sys.nosta", "sys.cpu", "sys.cpus", "sys.temperature", "mgmt",
    "onboarding", "cfg", "net", "model", "name", "sw_version", "uptime",
    "lstUpd", "azimuth", "maxrange", "radio.dlTPut", "radio.ulTPut",
    "radio.dlframeutil", "radio.ulframeutil", "radio.dlPktLossPer",
    "radio.ulPktLossPer", "radio.dlRetransPktsPer", "radio.ulRetransPktsPer",
    "radio.dlCapDropPktsPer", "radio.ulCapDropPktsPer", "radio.rfFreq",
    "radio.chWidth", "radio.txPower", "radio.dlFrmUtil", "radio.ulFrmUtil",
    "radio.suMimoFrmUtil", "radio.muMimoFrmUtil", "radio.dlSumimo",
    "radio.dlMumimo", "radio.ulSumimo", "radio.ulMumimo",
    "radio.dlMultiplexGain", "radio.ulMultiplexGain"
].join(",");

// Duración de la sesión cacheada por servidor. Es más corta que el intervalo
// del cron (5 min) a propósito: preferimos renovarla un poco antes de que
// venza en el propio cnMaestro, y además hay un reintento automático ante un
// 401/403 por si la sesión real dura menos de lo esperado.
const SESION_TTL_MS = 4 * 60 * 1000;
const TIMEOUT_MS = 30000;

// Caché de sesión en memoria, por IP de servidor. Evita hacer login contra
// cnMaestro en cada ciclo de captura (cada 5 minutos, por cada servidor),
// reduciendo la carga sobre los equipos on-prem y la latencia de cada ronda.
const sesionesPorServidor = new Map();

async function fetchConTimeout(url, options) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
        return await fetch(url, { ...options, signal: controller.signal });
    } finally {
        clearTimeout(timeout);
    }
}

async function iniciarSesion(ipServer, credentials) {
    const LOGIN_URL = `https://${ipServer}/cn-srv/login`;

    // Los servidores cnMaestro on-prem usan certificados autofirmados.
    process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

    const loginResponse = await fetchConTimeout(LOGIN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(credentials),
    });

    if (loginResponse.status !== 200) {
        throw new Error(`Fallo en Login. Status: ${loginResponse.status}`);
    }

    const loginData = await loginResponse.json();
    const cookies = loginResponse.headers.get('set-cookie');
    const headers = { "Authorization": `Bearer ${loginData.token}`, "Content-Type": "application/json" };
    if (cookies) headers["Cookie"] = cookies;

    const sesion = { headers, expiraEn: Date.now() + SESION_TTL_MS };
    sesionesPorServidor.set(ipServer, sesion);

    return sesion;
}

async function obtenerSesion(ipServer, credentials, forzarRenovacion = false) {
    const sesionCacheada = sesionesPorServidor.get(ipServer);

    if (!forzarRenovacion && sesionCacheada && sesionCacheada.expiraEn > Date.now()) {
        return sesionCacheada;
    }

    return iniciarSesion(ipServer, credentials);
}

export async function consultarCnMaestro(ipServer, credentials, camposCustom = null) {
    const camposAUsar = camposCustom || CAMPOS_DEFAULT;
    const DATA_URL = `https://${ipServer}/0/cn-srv/stats/devices?mode=ap&all=true&limit=0&fields=${encodeURIComponent(camposAUsar)}`;

    let sesion = await obtenerSesion(ipServer, credentials);
    let response = await fetchConTimeout(DATA_URL, { method: 'GET', headers: sesion.headers });

    if (response.status === 401 || response.status === 403) {
        // La sesión cacheada quedó inválida antes de lo previsto: forzamos un
        // login nuevo y reintentamos una única vez.
        logger.warn({ ipServer }, "Sesión de cnMaestro inválida, renovando login");
        sesion = await obtenerSesion(ipServer, credentials, true);
        response = await fetchConTimeout(DATA_URL, { method: 'GET', headers: sesion.headers });
    }

    if (response.status !== 200) {
        throw new Error(`Error en API de datos. Status: ${response.status}`);
    }

    const jsonRes = await response.json();
    return jsonRes.data?.devices || [];
}
