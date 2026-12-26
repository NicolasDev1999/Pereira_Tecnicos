import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { onAuthStateChanged, type User } from 'firebase/auth'
import { doc, onSnapshot } from 'firebase/firestore'
import { auth, db } from './firebase'

export type Rol = 'admin' | 'recepcion' | 'tecnico'
export const ROLES: Record<Rol, string> = { admin: 'Administrador', recepcion: 'Recepción', tecnico: 'Técnico' }
export interface Perfil { nombre: string; email: string; rol: Rol; activo: boolean }
interface Sesion { user: User | null; perfil: Perfil | null; cargando: boolean }

const Ctx = createContext<Sesion>({ user: null, perfil: null, cargando: true })
export const useSesion = () => useContext(Ctx)

export function ProveedorSesion({ children }: { children: ReactNode }) {
  const [s, set] = useState<Sesion>({ user: null, perfil: null, cargando: true })
  useEffect(() => {
    let parar = () => {}
    const salir = onAuthStateChanged(auth, user => {
      parar()
      if (!user) return set({ user, perfil: null, cargando: false })
      set({ user, perfil: null, cargando: true })
      // En tiempo real: desactivar una cuenta surte efecto de inmediato
      parar = onSnapshot(doc(db, 'users', user.uid),
        d => set({ user, perfil: (d.data() as Perfil) ?? null, cargando: false }),
        () => set({ user, perfil: null, cargando: false }))
    })
    return () => { parar(); salir() }
  }, [])
  return <Ctx.Provider value={s}>{children}</Ctx.Provider>
}
