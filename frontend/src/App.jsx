import { lazy, Suspense } from "react";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import ErrorBoundary from "./componentes/ErrorBoundary.jsx";
import Marco from "./componentes/Marco.jsx";
import Ahora from "./paginas/Ahora.jsx";
import Ajustes from "./paginas/Ajustes.jsx";
import Evento from "./paginas/Evento.jsx";
import Incidente from "./paginas/Incidente.jsx";
import NoEncontrada from "./paginas/NoEncontrada.jsx";

// Las pantallas con gráficos traen recharts: se cargan solo al abrirlas.
const Ap = lazy(() => import("./paginas/Ap.jsx"));
const Reportes = lazy(() => import("./paginas/Reportes.jsx"));

export default function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <Routes>
          <Route element={<Marco />}>
            <Route path="/" element={<Ahora />} />
            <Route path="/eventos/:id" element={<Evento />} />
            <Route path="/incidentes/:id" element={<Incidente />} />
            <Route path="/ap/:mac" element={<Suspense fallback={<p role="status" className="text-secundario">Cargando</p>}><Ap /></Suspense>} />
            <Route path="/reportes" element={<Suspense fallback={<p role="status" className="text-secundario">Cargando</p>}><Reportes /></Suspense>} />
            <Route path="/ajustes" element={<Ajustes />} />
            <Route path="*" element={<NoEncontrada />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </ErrorBoundary>
  );
}
