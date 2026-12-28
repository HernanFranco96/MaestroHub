import { Component } from "react";
import { AlertOctagon } from "lucide-react";

// Una falla al dibujar no deja la pantalla en blanco: muestra el aviso y permite recargar.
export default class ErrorBoundary extends Component {
  state = { fallo: false };

  static getDerivedStateFromError() {
    return { fallo: true };
  }

  componentDidCatch(error) {
    console.error("Error al dibujar la interfaz", error);
  }

  render() {
    if (!this.state.fallo) return this.props.children;
    return (
      <div role="alert" className="m-4 rounded-xl border border-critico bg-tarjeta p-4 text-texto">
        <p className="flex items-center gap-2 font-medium text-critico-texto">
          <AlertOctagon aria-hidden="true" size={18} />
          Algo falló al mostrar esta pantalla
        </p>
        <button type="button" className="mt-3 rounded border border-borde px-3 py-1.5 text-sm" onClick={() => window.location.reload()}>
          Recargar
        </button>
      </div>
    );
  }
}
