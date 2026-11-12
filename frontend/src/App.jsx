import { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation, useParams } from "react-router-dom";
import ErrorBoundary from "./componentes/ErrorBoundary.jsx";
import Marco from "./componentes/Marco.jsx";
import { SesionProvider, useSesion } from "./hooks/useSesion.js";
import { urlEntrar } from "./utils/sesion.js";
import Ahora from "./paginas/Ahora.jsx";
import Ajustes from "./paginas/Ajustes.jsx";
import APs from "./paginas/APs.jsx";
import Cuenta from "./paginas/Cuenta.jsx";
import Alarmas from "./paginas/Alarmas.jsx";
import Entrar from "./paginas/Entrar.jsx";
import Incidente from "./paginas/Incidente.jsx";
import NoEncontrada from "./paginas/NoEncontrada.jsx";
import SoloAdministradores from "./paginas/SoloAdministradores.jsx";

// Las pantallas con gráficos traen recharts: se cargan solo al abrirlas.
const Alarma = lazy(() => import("./paginas/Alarma.jsx"));
const Comparar = lazy(() => import("./paginas/Comparar.jsx"));
const Ap = lazy(() => import("./paginas/Ap.jsx"));
const Reportes = lazy(() => import("./paginas/Reportes.jsx"));
const Usuarios = lazy(() => import("./paginas/Usuarios.jsx"));

// Sin sesión nadie ve nada: lleva a /entrar?volver=<ruta actual>. También cubre la sesión que vence con la pantalla
// abierta (SesionProvider borra el usuario al recibir un 401 o el corte del socket).
function RutaProtegida() {
  const { usuario, cargando } = useSesion();
  const { pathname, search, hash } = useLocation();
  if (cargando) return <p role="status" className="p-8 text-center text-secundario">Cargando</p>;
  if (!usuario) return <Navigate to={urlEntrar(pathname + search + hash)} replace />;
  return <Marco />;
}

// La ruta vieja de un evento: una alarma guardada tiene el mismo id.
function RedirigirEvento() {
  const { id } = useParams();
  const { search, hash } = useLocation();
  return <Navigate to={`/alarmas/${encodeURIComponent(id)}${search}${hash}`} replace />;
}

// Pantallas solo de administrador: el operador ve "Solo administradores" (el backend igual responde 403).
function SoloAdmin({ children }) {
  const { rol } = useSesion();
  return rol === "admin" ? children : <SoloAdministradores />;
}

export default function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <SesionProvider>
          <Routes>
            <Route path="/entrar" element={<Entrar />} />
            <Route element={<RutaProtegida />}>
              <Route path="/" element={<Ahora />} />
              <Route path="/alarmas" element={<Alarmas />} />
              <Route path="/alarmas/:id" element={<Suspense fallback={<p role="status" className="text-secundario">Cargando</p>}><Alarma /></Suspense>} />
              <Route path="/eventos/:id" element={<RedirigirEvento />} />
              <Route path="/incidentes/:id" element={<Incidente />} />
              <Route path="/ap/:mac" element={<Suspense fallback={<p role="status" className="text-secundario">Cargando</p>}><Ap /></Suspense>} />
              <Route path="/reportes" element={<Suspense fallback={<p role="status" className="text-secundario">Cargando</p>}><Reportes /></Suspense>} />
              <Route path="/aps" element={<APs />} />
              <Route path="/ajustes" element={<SoloAdmin><Ajustes /></SoloAdmin>} />
              <Route path="/ajustes/usuarios" element={<SoloAdmin><Suspense fallback={<p role="status" className="text-secundario">Cargando</p>}><Usuarios /></Suspense></SoloAdmin>} />
              <Route path="/cuenta" element={<Cuenta />} />
              <Route path="/comparar" element={<Suspense fallback={<p role="status" className="text-secundario">Cargando</p>}><Comparar /></Suspense>} />
              <Route path="*" element={<NoEncontrada />} />
            </Route>
          </Routes>
        </SesionProvider>
      </BrowserRouter>
    </ErrorBoundary>
  );
}
