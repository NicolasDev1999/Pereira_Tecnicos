import { useState, type FormEvent } from 'react'
import { sendPasswordResetEmail, signInWithEmailAndPassword } from 'firebase/auth'
import { Link } from 'react-router-dom'
import { auth } from './firebase'

export default function Login() {
  const [email, setEmail] = useState(''), [clave, setClave] = useState('')
  const [aviso, setAviso] = useState(''), [ocupado, setOcupado] = useState(false)
  async function entrar(ev: FormEvent) {
    ev.preventDefault(); setOcupado(true); setAviso('')
    try { await signInWithEmailAndPassword(auth, email, clave) }
    catch { setAviso('No pudimos ingresar. Revisa el correo, la contraseña y tu conexión.') }
    finally { setOcupado(false) }
  }
  async function recuperar() {
    if (!email) return setAviso('Escribe tu correo para enviarte el enlace.')
    try { await sendPasswordResetEmail(auth, email); setAviso('Si la cuenta existe, recibirás un enlace.') }
    catch { setAviso('No se pudo enviar el enlace.') }
  }
  return (
    <main className="min-h-screen grid place-items-center p-4">
      <form onSubmit={entrar} className="panel page-enter w-full max-w-sm grid gap-3">
        <div className="mb-2 flex items-center gap-3">
          <span className="brand-mark" aria-hidden="true">TP</span>
          <div>
            <p className="eyebrow">Pereira · Colombia</p>
            <h1 className="text-2xl font-bold">Técnicos Pereira</h1>
          </div>
        </div>
        <label>Correo<input className="campo" type="email" required value={email} onChange={e => setEmail(e.target.value)} /></label>
        <label>Contraseña<input className="campo" type="password" required value={clave} onChange={e => setClave(e.target.value)} /></label>
        {aviso && <p role="alert" className="text-orange-300 text-sm">{aviso}</p>}
        <button className="boton" disabled={ocupado}>{ocupado ? 'Ingresando…' : 'Ingresar'}</button>
        <button type="button" className="text-sm text-slate-400 underline" onClick={recuperar}>Olvidé mi contraseña</button>
        <div className="mt-2 grid gap-2 border-t border-white/10 pt-4">
          <p className="text-center text-sm text-slate-400">¿Eres cliente?</p>
          <Link to="/consulta" className="boton-secundario justify-center text-center">
            Consultar estado de mi equipo
          </Link>
        </div>
      </form>
    </main>
  )
}
