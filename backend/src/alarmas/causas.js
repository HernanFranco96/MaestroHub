// Causas que un operador puede elegir al clasificar una alarma. Módulo puro: el frontend replica esta lista.
export const CAUSAS = [
  { clave: "corte_luz", etiqueta: "Corte de luz" },
  { clave: "enlace", etiqueta: "Enlace / backhaul" },
  { clave: "radio_ap", etiqueta: "Radio / AP" },
  { clave: "reinicio_manual", etiqueta: "Reinicio manual" },
  { clave: "clientes", etiqueta: "Clientes" },
  { clave: "desconocida", etiqueta: "Desconocida" },
  { clave: "otra", etiqueta: "Otra" },
];
export const CLAVES_CAUSA = CAUSAS.map((c) => c.clave);
export const NOTA_MAX = 500;
