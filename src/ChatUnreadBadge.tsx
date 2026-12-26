import { useEffect, useState } from 'react'
import {
  collection, doc, limit, onSnapshot, orderBy, query, serverTimestamp, setDoc, Timestamp, where,
} from 'firebase/firestore'
import { db } from './firebase'
import { useSesion } from './auth'

export default function ChatUnreadBadge() {
  const { user } = useSesion()
  const [noLeidos, setNoLeidos] = useState(0)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!user) {
      setNoLeidos(0)
      setError('')
      return
    }

    const referenciaLectura = doc(db, 'employeeChatReadStates', user.uid)
    let detenerMensajes = () => {}
    let inicializandoLectura = false
    let desmontado = false

    const detenerLectura = onSnapshot(referenciaLectura, snapshot => {
      if (desmontado) return
      const ultimaLectura = snapshot.data()?.lastReadAt
      if (!(ultimaLectura instanceof Timestamp)) {
        detenerMensajes()
        setNoLeidos(0)
        if (!inicializandoLectura) {
          inicializandoLectura = true
          void setDoc(referenciaLectura, { lastReadAt: serverTimestamp() }, { merge: true })
            .catch(errorLectura => {
              console.error('No se pudo inicializar el estado de lectura del chat.', errorLectura)
              setError('No se pudo cargar el contador del chat. Verifica las reglas de Firestore.')
            })
        }
        return
      }

      inicializandoLectura = true
      setError('')
      detenerMensajes()
      detenerMensajes = onSnapshot(
        query(
          collection(db, 'employeeChatMessages'),
          where('createdAt', '>', ultimaLectura),
          orderBy('createdAt', 'desc'),
          limit(100),
        ),
        mensajes => {
          setNoLeidos(mensajes.docs.filter(mensaje => mensaje.get('senderId') !== user.uid).length)
          setError('')
        },
        errorMensajes => {
          console.error('No se pudo actualizar el contador de mensajes sin leer.', errorMensajes)
          setNoLeidos(0)
          setError('No se pudo cargar el contador del chat. Verifica las reglas de Firestore.')
        },
      )
    }, errorLectura => {
      console.error('No se pudo cargar el estado de lectura del chat.', errorLectura)
      setNoLeidos(0)
      setError('No se pudo cargar el contador del chat. Verifica las reglas de Firestore.')
    })

    return () => {
      desmontado = true
      detenerLectura()
      detenerMensajes()
    }
  }, [user?.uid])

  if (error) {
    return <span className="badge badge--red" role="status" aria-label={error} title={error}>!</span>
  }
  if (!noLeidos) return null
  return (
    <span className="badge badge--red min-w-6 justify-center" role="status"
      aria-label={`${noLeidos} mensajes sin leer`}>
      {noLeidos > 99 ? '99+' : noLeidos}
    </span>
  )
}
