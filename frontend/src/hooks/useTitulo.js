import { useEffect } from "react";
import { tituloPestana } from "../utils/avisos.js";

// Título de la pestaña: «(3) Norte 2 · Vigía». Lo arman tres partes que cambian por separado: el contador de alarmas
// (useAvisos), la pantalla (Marco, según la ruta) y, si lo hay, el detalle que se está viendo (el nombre del AP).
let contador = 0;
let pantalla = null;
let detalle = null;
const pintar = () => { document.title = tituloPestana(contador, detalle ?? pantalla); };

export function fijarContador(n) { contador = n; pintar(); }
export function fijarPantalla(nombre) { pantalla = nombre; pintar(); }

export function useTitulo(nombre) {
  useEffect(() => {
    if (!nombre) return undefined;
    detalle = nombre;
    pintar();
    return () => { detalle = null; pintar(); };
  }, [nombre]);
}
