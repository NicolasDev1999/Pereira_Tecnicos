import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  addDoc, collection, doc, limit, onSnapshot, orderBy, query, serverTimestamp, setDoc, Timestamp,
} from 'firebase/firestore'
import { db } from './firebase'
import { useSesion } from './auth'

interface MensajeChat {
  id: string
  senderId: string
  senderName: string
  text: string
  createdAt: Timestamp | null
}

const MAX_MENSAJES = 100
const MAX_LONGITUD = 1000

function horaTexto(fecha: Timestamp | null) {
  if (!fecha) return 'Enviando…'
  return new Intl.DateTimeFormat('es-CO', { dateStyle: 'short', timeStyle: 'short' }).format(fecha.toDate())
}

export default function ChatGeneral() {
  const { user, perfil } = useSesion()
  const [mensajes, setMensajes] = useState<MensajeChat[] | null>(null)
  const [texto, setTexto] = useState('')
  const [error, setError] = useState('')
  const [enviando, setEnviando] = useState(false)
  const listaRef = useRef<HTMLDivElement | null>(null)
  const seguirAbajoRef = useRef(true)
  const ultimoMarcadoRef = useRef('')
  const marcandoRef = useRef('')

  useEffect(() => onSnapshot(
    query(collection(db, 'employeeChatMessages'), orderBy('createdAt', 'desc'), limit(MAX_MENSAJES)),
    snapshot => {
      const recientes = snapshot.docs.map(documento => {
        const datos = documento.data({ serverTimestamps: 'estimate' })
        return {
          id: documento.id,
          senderId: datos.senderId as string,
          senderName: datos.senderName as string,
          text: datos.text as string,
          createdAt: (datos.createdAt as Timestamp | undefined) ?? null,
        }
      }).reverse()
      setMensajes(recientes)
      setError('')
    },
    cargaError => {
      console.error('No se pudo cargar el chat general.', cargaError)
      setError('No se pudieron cargar los mensajes. Verifica tu conexión o los permisos de Firestore.')
      setMensajes([])
    }), [])

  useEffect(() => {
    const lista = listaRef.current
    if (lista && seguirAbajoRef.current) lista.scrollTop = lista.scrollHeight
  }, [mensajes])

  function marcarComoLeido(mensajeId: string | undefined) {
    if (!user || !mensajeId) return
    const claveMarcado = `${user.uid}:${mensajeId}`
    if (claveMarcado === ultimoMarcadoRef.current || claveMarcado === marcandoRef.current) return
    marcandoRef.current = claveMarcado
    void setDoc(doc(db, 'employeeChatReadStates', user.uid), {
      lastReadAt: serverTimestamp(),
    }, { merge: true }).then(() => {
      ultimoMarcadoRef.current = claveMarcado
    }).catch(errorLectura => {
      console.error('No se pudo marcar como leídos los mensajes del chat.', errorLectura)
      setError('No se pudo actualizar la lectura del chat. Verifica las reglas de Firestore.')
    }).finally(() => {
      if (marcandoRef.current === claveMarcado) marcandoRef.current = ''
    })
  }

  function actualizarPosicion() {
    const lista = listaRef.current
    if (lista) {
      seguirAbajoRef.current = lista.scrollHeight - lista.scrollTop - lista.clientHeight < 80
      if (seguirAbajoRef.current && mensajes?.length) marcarComoLeido(mensajes[mensajes.length - 1].id)
    }
  }

  const ultimoMensajeId = mensajes?.length ? mensajes[mensajes.length - 1].id : undefined
  useEffect(() => {
    if (seguirAbajoRef.current) marcarComoLeido(ultimoMensajeId)
  }, [ultimoMensajeId, user?.uid])

  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    const contenido = texto.trim()
    if (!contenido || enviando) return
    if (!user || !perfil) {
      setError('Tu sesión no está disponible. Vuelve a iniciar sesión.')
      return
    }

    setEnviando(true)
    setError('')
    seguirAbajoRef.current = true
    try {
      await addDoc(collection(db, 'employeeChatMessages'), {
        senderId: user.uid,
        senderName: perfil.nombre,
        text: contenido,
        createdAt: serverTimestamp(),
      })
      setTexto('')
    } catch (envioError) {
      console.error('No se pudo enviar el mensaje del chat general.', envioError)
      setError('No se pudo enviar el mensaje. Inténtalo de nuevo.')
    } finally {
      setEnviando(false)
    }
  }

  return (
    <section className="grid gap-5">
      <header className="panel">
        <p className="eyebrow">Comunicación del equipo</p>
        <h1 className="mt-2 text-3xl font-bold">Chat general</h1>
        <p className="mt-2 text-sm text-stone-300">Sala compartida para administración, recepción y técnicos.</p>
      </header>

      <section className="panel grid gap-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-semibold">Mensajes recientes</h2>
          <span className="badge badge--muted">Últimos {MAX_MENSAJES}</span>
        </div>

        <div ref={listaRef} onScroll={actualizarPosicion}
          className="grid max-h-[60vh] min-h-72 content-start gap-3 overflow-y-auto rounded-xl border border-white/10 bg-black/25 p-3"
          aria-live="polite" aria-label="Mensajes del chat general">
          {mensajes === null
            ? <p className="text-sm text-stone-400">Cargando mensajes…</p>
            : mensajes.length === 0
              ? <p className="m-auto text-center text-sm text-stone-400">Aún no hay mensajes. ¡Inicia la conversación!</p>
              : mensajes.map(mensaje => {
                const propio = mensaje.senderId === user?.uid
                return (
                  <article key={mensaje.id} className={`max-w-[88%] rounded-xl border p-3 sm:max-w-[75%] ${propio
                    ? 'ml-auto border-orange-400/30 bg-orange-500/10'
                    : 'mr-auto border-white/10 bg-white/[.04]'}`}>
                    <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                      <strong className={`text-sm ${propio ? 'text-orange-200' : 'text-stone-200'}`}>
                        {propio ? 'Tú' : mensaje.senderName}
                      </strong>
                      <time className="text-xs text-stone-500" dateTime={mensaje.createdAt?.toDate().toISOString()}>
                        {horaTexto(mensaje.createdAt)}
                      </time>
                    </div>
                    <p className="whitespace-pre-wrap break-words text-sm">{mensaje.text}</p>
                  </article>
                )
              })}
        </div>

        {error && <p role="alert" className="text-sm text-amber-300">{error}</p>}

        <form onSubmit={enviar} className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
          <label className="grid gap-1 text-sm">
            <span>Mensaje</span>
            <textarea className="campo mt-0 min-h-20 resize-y" value={texto} maxLength={MAX_LONGITUD}
              onChange={evento => setTexto(evento.target.value)}
              placeholder="Escribe para el equipo…" required />
            <span className="text-right text-xs text-stone-500">{texto.length}/{MAX_LONGITUD}</span>
          </label>
          <button type="submit" className="boton" disabled={!texto.trim() || enviando}>
            {enviando ? 'Enviando…' : 'Enviar mensaje'}
          </button>
        </form>
      </section>
    </section>
  )
}
