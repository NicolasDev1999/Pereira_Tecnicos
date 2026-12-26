import { useEffect, useState, type FormEvent } from 'react'
import { deleteApp, initializeApp } from 'firebase/app'
import { createUserWithEmailAndPassword, inMemoryPersistence, initializeAuth } from 'firebase/auth'
import { collection, doc, onSnapshot, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore'
import { config, db } from './firebase'
import { ROLES, useSesion, type Perfil, type Rol } from './auth'
import { eliminarUsuario } from './eliminaciones'

export default function Usuarios() {
  const { user } = useSesion()
  const [lista, setLista] = useState<(Perfil & { id: string })[] | null>(null)
  const [f, setF] = useState({ nombre: '', email: '', clave: '', rol: 'tecnico' as Rol })
  const [aviso, setAviso] = useState(''), [ocupado, setOcupado] = useState(false)
  const [eliminandoId, setEliminandoId] = useState('')
  useEffect(() => onSnapshot(collection(db, 'users'),
    s => setLista(s.docs.map(d => ({ id: d.id, ...(d.data() as Perfil) }))),
    () => setAviso('No se pudo cargar la lista.')), [])

  async function crear(ev: FormEvent) {
    ev.preventDefault(); setOcupado(true); setAviso('')
    // App secundaria: así crear la cuenta no cierra la sesión del administrador
    const temp = initializeApp(config, `alta-${Date.now()}`)
    try {
      const a = initializeAuth(temp, { persistence: inMemoryPersistence })
      const { user: nuevo } = await createUserWithEmailAndPassword(a, f.email, f.clave)
      try {
        await setDoc(doc(db, 'users', nuevo.uid), { nombre: f.nombre.trim(), email: nuevo.email, rol: f.rol, activo: true, creadoEn: serverTimestamp(), actualizadoEn: serverTimestamp() })
      } catch (err) { await nuevo.delete(); throw err }
      setF({ nombre: '', email: '', clave: '', rol: 'tecnico' }); setAviso('Usuario creado.')
    } catch { setAviso('No se creó el usuario. Verifica que el correo no exista y que la contraseña tenga 6 caracteres o más.') }
    finally { await deleteApp(temp); setOcupado(false) }
  }
  const cambiar = (id: string, cambio: Partial<Perfil>) =>
    updateDoc(doc(db, 'users', id), { ...cambio, actualizadoEn: serverTimestamp() })
      .then(() => setAviso('Cambio guardado.'), () => setAviso('No tienes permiso o no hay conexión.'))

  async function borrarUsuario(usuario: Perfil & { id: string }) {
    const ultimoAdminActivo = usuario.rol === 'admin' && usuario.activo
      && lista?.filter(elemento => elemento.rol === 'admin' && elemento.activo).length === 1
    if (ultimoAdminActivo) {
      setAviso('No se puede eliminar al último administrador activo.')
      return
    }
    if (!window.confirm(
      `¿Estás seguro de eliminar el perfil de ${usuario.nombre}? Se borrarán sus notas técnicas, estado de lectura y mensajes del chat; sus órdenes asignadas quedarán sin técnico. La cuenta de Firebase Authentication no se elimina desde esta aplicación y permanecerá sin perfil para acceder.`,
    )) return

    setEliminandoId(usuario.id)
    setAviso('')
    try {
      await eliminarUsuario(usuario.id)
      setAviso(`El perfil de ${usuario.nombre} fue eliminado. La cuenta de inicio de sesión de Firebase permanece creada.`)
    } catch (error) {
      console.error(`No se pudo eliminar al usuario ${usuario.id}.`, error)
      setAviso(error instanceof Error ? error.message : 'No se pudo eliminar el usuario. Revisa los permisos de Firestore y vuelve a intentar.')
    } finally {
      setEliminandoId('')
    }
  }

  return (
    <section className="grid gap-4">
      <h1 className="text-2xl font-semibold">Usuarios</h1>
      <form onSubmit={crear} className="panel grid gap-3 md:grid-cols-5 md:items-end">
        {([['nombre', 'Nombre', 'text'], ['email', 'Correo', 'email'], ['clave', 'Contraseña temporal', 'password']] as const).map(([k, t, tipo]) =>
          <label key={k}>{t}<input className="campo" type={tipo} required minLength={k === 'clave' ? 6 : 2} value={f[k]} onChange={e => setF({ ...f, [k]: e.target.value })} /></label>)}
        <label>Rol<select className="campo" value={f.rol} onChange={e => setF({ ...f, rol: e.target.value as Rol })}>
          {Object.entries(ROLES).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>
        <button className="boton" disabled={ocupado}>{ocupado ? 'Creando…' : 'Crear usuario'}</button>
      </form>
      {aviso && <p role="status" className="text-orange-300">{aviso}</p>}
      {!lista ? <p>Cargando…</p> : <div className="panel overflow-x-auto"><table className="w-full text-left">
        <thead><tr><th>Nombre</th><th>Correo</th><th>Rol</th><th>Acceso</th><th>Acciones</th></tr></thead>
        <tbody>{lista.map(u => <tr key={u.id} className="border-t border-slate-700">
          <td className="py-2">{u.nombre}</td><td>{u.email}</td>
          <td><select className="campo" disabled={u.id === user?.uid} value={u.rol} onChange={e => cambiar(u.id, { rol: e.target.value as Rol })}>
            {Object.entries(ROLES).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></td>
          <td><button className="underline disabled:opacity-40" disabled={u.id === user?.uid} onClick={() => cambiar(u.id, { activo: !u.activo })}>{u.activo ? 'Desactivar' : 'Activar'}</button></td>
          <td><button className="text-sm text-red-300 underline disabled:opacity-40"
            disabled={u.id === user?.uid || Boolean(eliminandoId)}
            onClick={() => void borrarUsuario(u)}>
            {eliminandoId === u.id ? 'Eliminando…' : 'Eliminar'}
          </button></td>
        </tr>)}</tbody></table></div>}
    </section>
  )
}
