// Agrupa pedidos de recarga: la primera llamada arma una espera y las siguientes hasta que se cumple no suman nada,
// así una caída masiva (decenas de alarmas seguidas) da una sola recarga. Temporizadores inyectables para probarlo.
export function crearRecargaAgrupada(recargar, esperaMs, poner = setTimeout, quitar = clearTimeout) {
  let id = null;
  return {
    pedir() {
      if (id !== null) return;
      id = poner(() => {
        id = null;
        recargar();
      }, esperaMs);
    },
    cancelar() {
      if (id !== null) quitar(id);
      id = null;
    },
  };
}
