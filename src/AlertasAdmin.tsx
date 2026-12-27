import { useEffect, useState } from 'react'
import {
  collection, doc, onSnapshot, query, updateDoc, where, type Timestamp,
} from 'firebase/firestore'
import { db } from './firebase'
import { useSesion } from './auth'
import { formatearCOP } from './formatos'
import { ETIQUETAS_ESTADO, type EstadoOrden } from './estados'

type TipoAlerta = 'estado' | 'repuesto' | 'no_reparable' | 'presupuesto'

interface AlertaAdmin {
  id: string
  orderId: string
  numero: string
  equipo: string
  estadoAnterior: EstadoOrden
  estadoNuevo: EstadoOrden
  tipo: TipoAlerta
  detalle: string
  presupuesto?: number | null
  usuarioNombre: string
  creadoEn: Timestamp | Date
  leida: boolean
  atendida: boolean
}

function fechaHoraTexto(valor: Timestamp | Date) {
  const fecha = valor instanceof Date ? valor : valor.toDate()
  return new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium', timeStyle: 'short' }).format(fecha)
}

export default function AlertasAdmin() {
  const { perfil } = useSesion()
  const puedeVerAlertas = perfil?.rol === 'admin' || perfil?.rol === 'recepcion'
  const [alertas, setAlertas] = useState<AlertaAdmin[] | null>(null)
  const [aviso, setAviso] = useState('')
  const [alertaOcupada, setAlertaOcupada] = useState('')

  useEffect(() => {
    if (!puedeVerAlertas) {
      setAlertas([])
      return
    }

    return onSnapshot(
      query(collection(db, 'adminNotifications'), where('leida', '==', false)),
      snapshot => {
        setAlertas(snapshot.docs.map(documento => ({ id: documento.id, ...documento.data() } as AlertaAdmin))
          .sort((a, b) => {
            const fechaA = a.creadoEn instanceof Date ? a.creadoEn.getTime() : a.creadoEn.toMillis()
            const fechaB = b.creadoEn instanceof Date ? b.creadoEn.getTime() : b.creadoEn.toMillis()
            return fechaB - fechaA
          }))
        setAviso('')
      },
      error => {
        console.error('No se pudieron cargar las alertas del taller.', error)
        setAlertas([])
        setAviso(`No se pudieron cargar las alertas. Verifica las reglas publicadas en Firestore. ${error.message}`)
      },
    )
  }, [puedeVerAlertas])

  if (!puedeVerAlertas) return null

  const pendientes = (alertas ?? []).filter(alerta =>
    alerta.tipo === 'repuesto' ? !alerta.atendida : !alerta.leida).length

  async function atender(alerta: AlertaAdmin) {
    setAlertaOcupada(alerta.id)
    setAviso('')
    try {
      await updateDoc(doc(db, 'adminNotifications', alerta.id),
        alerta.tipo === 'repuesto' ? { atendida: true, leida: true } : { leida: true })
    } catch (error) {
      console.error(`No se pudo actualizar la alerta de la orden ${alerta.numero}.`, error)
      setAviso(`No se pudo actualizar la alerta. Verifica las reglas de Firestore y tu conexión. ${error instanceof Error ? error.message : String(error)}`)
    } finally {
      setAlertaOcupada('')
    }
  }

  return (
    <section className="panel alertas-panel" aria-label="Alertas del taller">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="alertas-cabecera">
          <span className="alertas-icono" aria-hidden="true">
            <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.8">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 17h5l-1.4-1.4A2 2 0 0 1 18 14.2V11a6 6 0 0 0-4.5-5.8V4a1.5 1.5 0 0 0-3 0v1.2A6 6 0 0 0 6 11v3.2a2 2 0 0 1-.6 1.4L4 17h5m6 0a3 3 0 0 1-6 0" />
            </svg>
          </span>
          <div>
            <p className="eyebrow">{pendientes ? 'Requiere atención' : 'Seguimiento en vivo'}</p>
            <h2 className="text-lg font-bold">Alertas del taller</h2>
          </div>
        </div>
        <span role="status" aria-live="polite"
          className={`alertas-contador${pendientes ? '' : ' alertas-contador--vacio'}`}>
          {pendientes > 0 && <span className="alertas-punto" aria-hidden="true" />}
          {pendientes} {pendientes === 1 ? 'pendiente' : 'pendientes'}
        </span>
      </header>

      {aviso && <p role="alert" className="mt-3 text-sm text-amber-200">{aviso}</p>}
      {alertas === null
        ? <p className="mt-3 text-sm text-slate-400">Cargando alertas…</p>
        : alertas.length === 0
          ? <p className="mt-3 text-sm text-slate-400">Aún no hay cambios de estado, solicitudes o presupuestos notificados.</p>
          : <ul className="alertas-lista">
            {alertas.map(alerta => {
              const pendiente = alerta.tipo === 'repuesto' ? !alerta.atendida : !alerta.leida
              const tono = alerta.tipo === 'repuesto'
                ? 'alerta--amarilla'
                : alerta.tipo === 'presupuesto'
                  ? 'alerta--amarilla'
                  : alerta.tipo === 'no_reparable'
                  ? 'alerta--roja'
                  : 'alerta--naranja'
              const titulo = alerta.tipo === 'repuesto'
                ? 'Repuesto por conseguir'
                : alerta.tipo === 'presupuesto'
                  ? 'Presupuesto del técnico'
                : alerta.tipo === 'no_reparable'
                  ? 'Equipo no reparable'
                  : 'Cambio de estado'

              return (
                <li key={alerta.id} className={`alerta ${tono}${pendiente ? ' alerta--pendiente' : ' alerta--atendida'}`}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="font-semibold">{titulo} · {alerta.numero}</p>
                      <p className="mt-1 text-sm">{alerta.equipo}</p>
                      <p className="mt-1 text-xs opacity-75">
                        {alerta.tipo === 'presupuesto'
                          ? alerta.presupuesto === null
                            ? 'Presupuesto retirado'
                            : `Presupuesto estimado: ${formatearCOP(alerta.presupuesto ?? 0)}`
                          : `${ETIQUETAS_ESTADO[alerta.estadoAnterior]} → ${ETIQUETAS_ESTADO[alerta.estadoNuevo]}`}
                        {' · '}{alerta.usuarioNombre} · {fechaHoraTexto(alerta.creadoEn)}
                      </p>
                    </div>
                    {pendiente
                      ? <button className="boton alertas-accion" disabled={alertaOcupada === alerta.id}
                        aria-label={alerta.tipo === 'repuesto'
                          ? `Marcar como gestionado el repuesto de ${alerta.numero}`
                          : `Marcar como leída la alerta de ${alerta.numero}`}
                        onClick={() => void atender(alerta)}>
                        {alertaOcupada === alerta.id
                          ? 'Guardando…'
                          : alerta.tipo === 'repuesto' ? 'Marcar repuesto gestionado' : 'Marcar leída'}
                      </button>
                      : <span className="text-xs opacity-70">{alerta.tipo === 'repuesto' ? 'Repuesto gestionado' : 'Leída'}</span>}
                  </div>
                  {alerta.detalle && <p className="mt-2 text-sm">Detalle: {alerta.detalle}</p>}
                </li>
              )
            })}
          </ul>}
    </section>
  )
}
