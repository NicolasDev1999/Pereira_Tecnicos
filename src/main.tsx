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
import ConsultaPublica from './ConsultaPublica'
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
  return (
    <div className="min-h-screen md:flex">
      <nav className="flex flex-wrap items-center gap-3 border-b border-slate-800 p-4 md:w-56 md:flex-col md:items-stretch md:border-r md:border-b-0">
        <strong>Taller de audio</strong>
        <NavLink to="/" className="enlace">Inicio</NavLink>
        {recepcion && <NavLink to="/clientes" className="enlace">Clientes</NavLink>}
        {recepcion && <NavLink to="/ordenes" className="enlace">Órdenes</NavLink>}
        {tecnico && <NavLink to="/tecnico" className="enlace">Mis órdenes</NavLink>}
        {admin && <NavLink to="/usuarios" className="enlace">Usuarios</NavLink>}
        <button className="text-left text-slate-400 md:mt-auto" onClick={() => signOut(auth)}>Cerrar sesión</button>
      </nav>
      <main className="flex-1 p-4 md:p-8">
        <Routes>
          <Route path="/" element={
            <section className="grid gap-5">
              <div>
                <h1 className="text-2xl font-semibold">Hola, {perfil.nombre}</h1>
                <p className="mt-1 text-slate-400">Rol: {ROLES[perfil.rol]}</p>
              </div>
              {recepcion && <div className="grid gap-4 sm:grid-cols-2">
                <NavLink to="/clientes" className="panel block hover:border-cyan-400">
                  <h2 className="text-lg font-semibold">Clientes</h2>
                  <p className="mt-1 text-sm text-slate-400">Registra y consulta los clientes del taller.</p>
                </NavLink>
                <NavLink to="/ordenes" className="panel block hover:border-cyan-400">
                  <h2 className="text-lg font-semibold">Órdenes de reparación</h2>
                  <p className="mt-1 text-sm text-slate-400">Recibe equipos y genera comprobantes.</p>
                </NavLink>
              </div>}
              {tecnico && <NavLink to="/tecnico" className="panel block hover:border-cyan-400">
                <h2 className="text-lg font-semibold">Mis órdenes asignadas</h2>
                <p className="mt-1 text-sm text-slate-400">Consulta tus trabajos, actualiza su estado y revisa el historial.</p>
              </NavLink>}
            </section>
          } />
          <Route path="/clientes" element={recepcion ? <Clientes /> : <Navigate to="/" replace />} />
          <Route path="/ordenes" element={recepcion ? <Ordenes /> : <Navigate to="/" replace />} />
          <Route path="/ordenes/:id/comprobante" element={recepcion ? <Comprobante /> : <Navigate to="/" replace />} />
          <Route path="/tecnico" element={tecnico ? <Tecnico /> : <Navigate to="/" replace />} />
          <Route path="/usuarios" element={admin ? <Usuarios /> : <Navigate to="/" replace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  )
}
createRoot(document.getElementById('root')!).render(
  configurado
    ? <BrowserRouter basename={import.meta.env.BASE_URL}><ProveedorSesion><App /></ProveedorSesion></BrowserRouter>
    : <p className="p-8">Falta configurar Firebase: copia .env.example como .env.local y completa los valores.</p>)
