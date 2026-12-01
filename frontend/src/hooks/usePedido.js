import { useEffect, useRef, useState } from "react";
import { pedirJson } from "./useApi.js";
import { textoPedidoAp, textoPedidoTorre } from "../utils/pedido.js";
import { AVISO_TOPE_PEDIDO, cargarAlarmasPedidoConTope, entradaPedidoAp, entradaPedidoTorre } from "../utils/resumenReportes.js";

// Pedido a campo (Reportes, APs, ficha de AP): pide las alarmas del período (todas las páginas) y la identidad de
// /api/aps (o la que se le pasa en `aps`), y arma el texto. `pedido`: { clave, texto?, aviso?, error?, reintentar }; sin texto ni
// error, se está armando.
export function usePedido({ rango, red, aps }) {
  const [pedido, setPedido] = useState(null);
  const control = useRef(null);
  useEffect(() => () => control.current?.abort(), []);

  async function armar(clave, filtro, construir) {
    control.current?.abort();
    const c = new AbortController();
    control.current = c;
    const reintentar = () => armar(clave, filtro, construir);
    setPedido({ clave, reintentar });
    try {
      const [{ alarmas, tope }, identidad] = await Promise.all([
        cargarAlarmasPedidoConTope({ ...filtro, desde: rango.desde, hasta: rango.hasta, red }, pedirJson, c.signal),
        aps ?? pedirJson("/api/aps", c.signal),
      ]);
      const periodo = { desde: rango.desde, hasta: rango.hasta };
      setPedido({ clave, texto: construir({ alarmas, aps: identidad, periodo, origen: window.location.origin }), aviso: tope ? AVISO_TOPE_PEDIDO : null, reintentar });
    } catch (err) {
      if (err?.name === "AbortError") return;
      setPedido({ clave, error: err?.message || "error desconocido", reintentar });
    }
  }

  return {
    pedido,
    ocupado: (clave) => pedido?.clave === clave && !pedido.texto && !pedido.error,
    cerrar: () => setPedido(null),
    deAp: (fila) => armar(`ap:${fila.mac}`, { mac: fila.mac }, (d) => textoPedidoAp(entradaPedidoAp({ fila, ...d }))),
    deTorre: (torre) => armar(`torre:${torre}`, { torre }, (d) => textoPedidoTorre(entradaPedidoTorre({ torre, ...d }))),
  };
}
