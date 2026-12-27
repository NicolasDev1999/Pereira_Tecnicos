import { createRoot } from 'react-dom/client'
import { BrowserRouter, Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom'
import { signOut } from 'firebase/auth'
import { auth, configurado } from './firebase'
import { ProveedorSesion, ROLES, useSesion } from './auth'
import Login from './Login'
import Usuarios from './Usuarios'
import Clientes from './Clientes'
import Ordenes, { Comprobante } from './Ordenes'
import Tecnico from './Tecnico'
import ChatGeneral from './ChatGeneral'
import ChatUnreadBadge from './ChatUnreadBadge'
import Herramientas from './Herramientas'
import { AudioSpectrumProvider, EspectroFondo } from './AudioSpectrum'
import ConsultaPublica from './ConsultaPublica'
import AlertasAdmin from './AlertasAdmin'
import ArchivoOrdenes from './ArchivoOrdenes'
import DashboardAdmin from './DashboardAdmin'
import EditarOrdenAdmin from './EditarOrdenAdmin'
import './index.css'

function App() {
  const location = useLocation()
  const { user, perfil, cargando } = useSesion()
  if (location.pathname.replace(/\/+$/, '') === '/consulta') return <ConsultaPublica />
  if (cargando) return <p className="p-8">Cargando…</p>
  if (!user) return <Login />
  if (!perfil?.activo) return <div className="p-8 grid gap-3 justify-start"><p>Tu cuenta no tiene acceso. Pide al administrador que la active.</p><button className="boton" onClick={() => signOut(auth)}>Cerrar sesión</button></div>
  const admin = perfil.rol === 'admin'
  const recepcion = admin || perfil.rol === 'recepcion'
  const tecnico = perfil.rol === 'tecnico'
  const puedeVerEstacionTecnica = recepcion || tecnico
  return (
    <AudioSpectrumProvider>
    <div className="app-shell min-h-screen md:flex">
      <EspectroFondo />
      <nav aria-label="Navegación principal" className="sticky top-0 z-30 flex flex-col gap-2 border-b border-white/10 bg-[#101010]/95 p-3 shadow-lg shadow-black/30 backdrop-blur-xl md:h-screen md:w-64 md:shrink-0 md:gap-4 md:self-start md:overflow-y-auto md:border-r md:border-b-0 md:p-4">
        <div className="flex items-center justify-between gap-3 md:justify-start">
          <NavLink to="/" className="flex min-w-0 items-center gap-3">
            <span className="brand-mark" aria-hidden="true">TP</span>
            <span className="grid min-w-0">
              <strong className="truncate text-sm tracking-wide">Técnicos Pereira</strong>
              <span className="truncate text-xs text-stone-400">Servicio técnico de audio</span>
            </span>
          </NavLink>
          <button className="shrink-0 rounded-lg px-2 py-2 text-xs font-semibold text-stone-300 hover:bg-white/10 hover:text-white md:hidden"
            onClick={() => signOut(auth)}>Salir</button>
        </div>
        <div className="flex min-w-0 gap-1 overflow-x-auto overscroll-x-contain pb-1 md:flex-1 md:flex-col md:gap-2 md:overflow-x-visible md:overflow-y-auto md:pb-0">
          <NavLink to="/" className="enlace shrink-0 whitespace-nowrap md:shrink">Inicio</NavLink>
          {recepcion && <NavLink to="/clientes" className="enlace shrink-0 whitespace-nowrap md:shrink">Clientes</NavLink>}
          {recepcion && <NavLink to="/ordenes" className="enlace shrink-0 whitespace-nowrap md:shrink">Órdenes</NavLink>}
          {recepcion && <NavLink to="/archivo" className="enlace shrink-0 whitespace-nowrap md:shrink">Archivo</NavLink>}
          {admin && <NavLink to="/dashboard" className="enlace shrink-0 whitespace-nowrap md:shrink">Estadísticas</NavLink>}
          {puedeVerEstacionTecnica && <NavLink to="/tecnico" className="enlace shrink-0 whitespace-nowrap md:shrink">{tecnico ? 'Mis órdenes' : 'Estación técnica'}</NavLink>}
          <NavLink to="/chat" className="enlace flex shrink-0 items-center justify-between gap-3 whitespace-nowrap md:shrink">
            <span className="flex items-center gap-2">
              <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8">
                <path strokeLinecap="round" strokeLinejoin="round" d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" />
              </svg>
              Chat general
            </span>
            <ChatUnreadBadge />
          </NavLink>
          <NavLink to="/herramientas" className="enlace shrink-0 whitespace-nowrap md:shrink">Audio y YouTube</NavLink>
          {admin && <NavLink to="/usuarios" className="enlace shrink-0 whitespace-nowrap md:shrink">Usuarios</NavLink>}
        </div>
        <button className="mt-auto hidden rounded-lg px-3 py-2 text-left text-sm text-stone-400 hover:bg-white/10 hover:text-white md:block"
          onClick={() => signOut(auth)}>Cerrar sesión</button>
      </nav>
      <main className="flex-1 p-4 md:p-8">
        <div className="page-enter mx-auto max-w-screen-2xl">
        {recepcion && <AlertasAdmin />}
        <Routes>
          <Route path="/" element={
            <section className="grid gap-5">
              <div>
                <p className="eyebrow">Panel de trabajo</p>
                <h1 className="mt-2 text-3xl font-bold">Hola, {perfil.nombre}</h1>
                <p className="mt-1 text-stone-400">Rol: {ROLES[perfil.rol]}</p>
              </div>
              {recepcion && <div className="grid gap-4 sm:grid-cols-2">
                <NavLink to="/clientes" className="panel block hover:border-orange-400">
                  <p className="eyebrow">Directorio</p>
                  <h2 className="mt-2 text-xl font-semibold">Clientes</h2>
                  <p className="mt-1 text-sm text-stone-400">Registra y consulta los clientes del taller.</p>
                </NavLink>
                <NavLink to="/ordenes" className="panel block hover:border-orange-400">
                  <p className="eyebrow">Flujo del taller</p>
                  <h2 className="mt-2 text-xl font-semibold">Órdenes de reparación</h2>
                  <p className="mt-1 text-sm text-stone-400">Recibe equipos, sigue sus estados y gestiona repuestos.</p>
                </NavLink>
                <NavLink to="/archivo" className="panel block hover:border-orange-400">
                  <p className="eyebrow">Historial</p>
                  <h2 className="mt-2 text-xl font-semibold">Archivo de órdenes</h2>
                  <p className="mt-1 text-sm text-stone-400">Consulta las órdenes entregadas por día, semana o mes.</p>
                </NavLink>
                {admin && <NavLink to="/dashboard" className="panel block hover:border-orange-400">
                  <p className="eyebrow">Administración</p>
                  <h2 className="mt-2 text-xl font-semibold">Estadísticas</h2>
                  <p className="mt-1 text-sm text-stone-400">Revisa el volumen de órdenes, clientes y pagos.</p>
                </NavLink>}
              </div>}
              {tecnico && <NavLink to="/tecnico" className="panel block hover:border-orange-400">
                <p className="eyebrow">Mi estación</p>
                <h2 className="mt-2 text-xl font-semibold">Mis órdenes asignadas</h2>
                <p className="mt-1 text-sm text-stone-400">Actualiza el avance, solicita repuestos y revisa el historial.</p>
              </NavLink>}
              {recepcion && <NavLink to="/tecnico" className="panel block hover:border-orange-400">
                <p className="eyebrow">Vista de trabajo</p>
                <h2 className="mt-2 text-xl font-semibold">Estación técnica</h2>
                <p className="mt-1 text-sm text-stone-400">Consulta el detalle y el historial de todas las órdenes.</p>
              </NavLink>}
              <NavLink to="/herramientas" className="panel block hover:border-orange-400">
                <p className="eyebrow">Diagnóstico</p>
                <h2 className="mt-2 text-xl font-semibold">Audio y YouTube</h2>
                <p className="mt-1 text-sm text-stone-400">Abre el ecualizador de audio o busca pistas de prueba en YouTube.</p>
              </NavLink>
              <NavLink to="/chat" className="panel block hover:border-orange-400">
                <p className="eyebrow">Equipo de trabajo</p>
                <h2 className="mt-2 text-xl font-semibold">Chat general</h2>
                <p className="mt-1 text-sm text-stone-400">Comunícate en tiempo real con recepción, técnicos y administración.</p>
              </NavLink>
            </section>
          } />
          <Route path="/clientes" element={recepcion ? <Clientes /> : <Navigate to="/" replace />} />
          <Route path="/ordenes" element={recepcion ? <Ordenes /> : <Navigate to="/" replace />} />
          <Route path="/ordenes/:id/editar" element={admin ? <EditarOrdenAdmin /> : <Navigate to="/" replace />} />
          <Route path="/archivo" element={recepcion ? <ArchivoOrdenes /> : <Navigate to="/" replace />} />
          <Route path="/dashboard" element={admin ? <DashboardAdmin /> : <Navigate to="/" replace />} />
          <Route path="/ordenes/:id/comprobante" element={recepcion ? <Comprobante /> : <Navigate to="/" replace />} />
          <Route path="/tecnico" element={puedeVerEstacionTecnica ? <Tecnico /> : <Navigate to="/" replace />} />
          <Route path="/chat" element={<ChatGeneral />} />
          <Route path="/herramientas" element={<Herramientas />} />
          <Route path="/usuarios" element={admin ? <Usuarios /> : <Navigate to="/" replace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </div>
      </main>
    </div>
    </AudioSpectrumProvider>
  )
}
createRoot(document.getElementById('root')!).render(
  configurado
    ? <BrowserRouter basename={import.meta.env.BASE_URL}><ProveedorSesion><App /></ProveedorSesion></BrowserRouter>
    : <p className="p-8">Falta configurar Firebase: copia .env.example como .env.local y completa los valores.</p>)
