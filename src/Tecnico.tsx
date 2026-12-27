import { useEffect, useMemo, useState } from 'react'
import {
  collection, doc, onSnapshot, orderBy, query, runTransaction, serverTimestamp, setDoc, Timestamp, where,
} from 'firebase/firestore'
import { db } from './firebase'
import { useSesion } from './auth'
import { codigoCliente, codigoCortoOrden, formatearCOP, formatearTelefono, numeroWhatsApp } from './formatos'
import FinanzasOrden, { type TipoPago } from './FinanzasOrden'
import FlujoOrden from './FlujoOrden'
import { CLASES_ESTADO, ETIQUETAS_ESTADO, type EstadoOrden } from './estados'

type Estado = EstadoOrden

interface EquipoOrden {
  equipo: string
  falla: string
  cantidad?: number
  detalles?: string
}

interface EquipoOrdenCompleto extends EquipoOrden {
  cantidad: number
  detalles: string
}

interface Orden {
  id: string
  numero: string
  codigoSeguimiento?: string
  clienteNombre: string
  clienteCorreo?: string
  clienteTelefono: string
  clienteId?: string
  equipo: string
  falla: string
  equipos?: EquipoOrden[]
  estado: Estado
  prioridad: string
  tecnicoId?: string | null
  tecnicoNombre?: string | null
  fechaEstimada: Timestamp | Date | null
  presupuesto: number | null
  totalAbonado?: number
  garantiaActiva?: boolean
  creadoEn: Timestamp | Date
  actualizadoEn?: Timestamp | Date
  equipoRecibidoPorId?: string | null
  equipoRecibidoPorNombre?: string | null
  equipoRecibidoEn?: Timestamp | Date | null
}

interface RegistroTecnico {
  id: string
  archivado: boolean
  nota: string
  resumen: ResumenOrden
}

interface ResumenOrden {
  numero: string
  clienteNombre: string
  clienteCorreo: string
  clienteTelefono: string
  clienteId: string
  equipo: string
  falla: string
  equipos?: EquipoOrden[]
  estado: Estado
  prioridad: string
  fechaEstimada: Timestamp | Date | null
  presupuesto: number | null
  totalAbonado?: number
  creadoEn: Timestamp | Date
}

interface Evento {
  id: string
  estadoAnterior: Estado | null
  estadoNuevo: Estado
  usuarioNombre: string
  comentario: string
  creadoEn: Timestamp | Date
}

function equiposDeOrden(orden: Pick<Orden, 'equipos' | 'equipo' | 'falla'>): EquipoOrdenCompleto[] {
  return orden.equipos?.length
    ? orden.equipos.map(equipo => ({ ...equipo, cantidad: equipo.cantidad ?? 1, detalles: equipo.detalles ?? '' }))
    : [{ equipo: orden.equipo, falla: orden.falla, cantidad: 1, detalles: '' }]
}

interface RegistroCustodia {
  id: string
  tecnicoNombre: string
  recibidoEn: Timestamp | Date
}

const accionesPorEstado: Record<Estado, { estado: Estado; texto: string }[]> = {
  recibido: [{ estado: 'diagnostico', texto: 'Iniciar diagnóstico' }],
  diagnostico: [
    { estado: 'reparacion', texto: 'Iniciar reparación' },
    { estado: 'esperando_repuesto', texto: 'Solicitar repuesto' },
    { estado: 'listo', texto: 'Marcar listo' },
    { estado: 'no_reparable', texto: 'Marcar no reparable' },
  ],
  reparacion: [
    { estado: 'esperando_repuesto', texto: 'Solicitar repuesto' },
    { estado: 'listo', texto: 'Marcar listo' },
    { estado: 'no_reparable', texto: 'Marcar no reparable' },
  ],
  esperando_repuesto: [
    { estado: 'reparacion', texto: 'Continuar reparación' },
    { estado: 'listo', texto: 'Marcar listo' },
    { estado: 'no_reparable', texto: 'Marcar no reparable' },
  ],
  listo: [],
  no_reparable: [],
  entregado: [],
}

function fechaTexto(valor: Timestamp | Date | null | undefined) {
  if (!valor) return 'Sin definir'
  const fecha = valor instanceof Timestamp ? valor.toDate() : valor
  return new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium' }).format(fecha)
}

function fechaHoraTexto(valor: Timestamp | Date) {
  const fecha = valor instanceof Timestamp ? valor.toDate() : valor
  return new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium', timeStyle: 'short' }).format(fecha)
}

function normalizar(texto: string) {
  return texto.toLocaleLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim()
}

function HistorialOrden({ id }: { id: string }) {
  const [eventos, setEventos] = useState<Evento[] | null>(null)
  const [aviso, setAviso] = useState('')

  useEffect(() => onSnapshot(
    query(collection(db, 'repairOrders', id, 'history'), orderBy('creadoEn', 'desc')),
    snapshot => {
      setEventos(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as Evento)))
      setAviso('')
    },
    error => {
      console.error(`No se pudo cargar el historial de la orden ${id}.`, error)
      setAviso('No se pudo cargar el historial.')
      setEventos([])
    }), [id])

  return (
    <details className="border-t border-slate-700 pt-3">
      <summary className="cursor-pointer text-sm font-medium text-orange-300">Historial</summary>
      {aviso && <p role="status" className="mt-2 text-sm text-amber-300">{aviso}</p>}
      {eventos === null ? <p className="mt-2 text-sm text-slate-400">Cargando historial…</p>
        : eventos.length === 0 ? <p className="mt-2 text-sm text-slate-400">Sin movimientos.</p>
          : <ol className="mt-3 grid gap-3">
            {eventos.map(evento =>
              <li key={evento.id} className="border-l-2 border-slate-600 pl-3 text-sm">
                <p className="font-medium">{evento.estadoAnterior ? `${ETIQUETAS_ESTADO[evento.estadoAnterior]} → ` : ''}{ETIQUETAS_ESTADO[evento.estadoNuevo]}</p>
                <p className="text-slate-400">{fechaHoraTexto(evento.creadoEn)} · {evento.usuarioNombre}</p>
                {evento.comentario && <p className="mt-1">{evento.comentario}</p>}
              </li>)}
          </ol>}
    </details>
  )
}

function HistorialCustodia({ id, codigo }: { id: string; codigo: string }) {
  const [registros, setRegistros] = useState<RegistroCustodia[] | null>(null)
  const [aviso, setAviso] = useState('')

  useEffect(() => onSnapshot(
    query(collection(db, 'repairOrders', id, 'custody'), orderBy('recibidoEn', 'desc')),
    snapshot => {
      setRegistros(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as RegistroCustodia)))
      setAviso('')
    },
    error => {
      console.error(`No se pudo cargar la custodia de la orden ${id}.`, error)
      setRegistros([])
      setAviso('No se pudo cargar el registro de custodia.')
    }), [id])

  return (
    <details className="border-t border-slate-700 pt-3">
      <summary className="cursor-pointer text-sm font-medium text-orange-300">Registro de custodia</summary>
      {aviso && <p role="status" className="mt-2 text-sm text-amber-300">{aviso}</p>}
      {registros === null ? <p className="mt-2 text-sm text-slate-400">Cargando registros…</p>
        : registros.length === 0 ? <p className="mt-2 text-sm text-slate-400">Aún no hay recepciones confirmadas.</p>
          : <ol className="mt-3 grid gap-2">
            {registros.map(registro =>
              <li key={registro.id} className="border-l-2 border-orange-500/50 pl-3 text-sm">
                <p>Equipo {codigo} recibido por {registro.tecnicoNombre}</p>
                <p className="text-slate-400">{fechaHoraTexto(registro.recibidoEn)}</p>
              </li>)}
          </ol>}
    </details>
  )
}

function TarjetaOrden({
  orden, registro, editable, mostrarNotas, verHistorial, ocupado, onCambiarEstado, onGuardarRegistro,
  onConfirmarRecepcion, onGuardarPresupuesto, onRegistrarAbono, onEditarAbono, mostrarPagos, esAdmin,
}: {
  orden: Orden
  registro?: RegistroTecnico
  editable: boolean
  mostrarNotas: boolean
  verHistorial: boolean
  ocupado: boolean
  onCambiarEstado: (orden: Orden, estado: Estado, comentario: string) => Promise<void>
  onGuardarRegistro: (orden: Orden, nota: string, archivado: boolean) => Promise<void>
  onConfirmarRecepcion: (orden: Orden) => Promise<void>
  onGuardarPresupuesto: (orden: Orden, valor: number | null) => Promise<boolean>
  onRegistrarAbono: (orden: Orden, monto: number, tipo: TipoPago) => Promise<boolean>
  onEditarAbono: (orden: Orden, abonoId: string, monto: number) => Promise<boolean>
  mostrarPagos: boolean
  esAdmin: boolean
}) {
  const [comentario, setComentario] = useState('')
  const [nota, setNota] = useState(registro?.nota ?? '')
  const [abierta, setAbierta] = useState(false)
  const acciones = accionesPorEstado[orden.estado] ?? []
  const archivado = registro?.archivado === true && orden.estado === 'entregado'
  const telefono = orden.clienteTelefono.replace(/[^\d+]/g, '')
  const telefonoWA = numeroWhatsApp(orden.clienteTelefono)
  const requiereDetalle = (estado: Estado) => estado === 'esperando_repuesto' || estado === 'no_reparable'

  useEffect(() => setNota(registro?.nota ?? ''), [registro?.nota])

  return (
    <details className="panel" onToggle={e => setAbierta(e.currentTarget.open)}>
      <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold">{orden.numero} · {orden.equipo}</h2>
          <p className="text-sm text-slate-400">{orden.clienteNombre} · {formatearTelefono(orden.clienteTelefono)}</p>
          <p className="mt-1 font-mono text-sm font-bold text-orange-300">ID de cinta: {codigoCortoOrden(orden.numero)}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className={`badge ${CLASES_ESTADO[orden.estado]}`}>{ETIQUETAS_ESTADO[orden.estado]}</span>
          {orden.garantiaActiva && <span className="badge badge--yellow">Garantía en curso</span>}
          <span className="text-slate-400">{archivado ? 'Archivada' : 'Ver detalles'}</span>
        </div>
      </summary>

      <div className="mt-4 grid gap-4 border-t border-slate-700 pt-4">
        <section className="grid gap-2">
          <h3 className="font-medium">Contacto del cliente</h3>
          <p>{orden.clienteNombre} · {codigoCliente(orden.clienteId ?? '')}</p>
          <p>{formatearTelefono(orden.clienteTelefono)}</p>
          {orden.clienteCorreo && <p><a className="text-orange-300 underline" href={`mailto:${orden.clienteCorreo}`}>{orden.clienteCorreo}</a></p>}
          <div className="flex flex-wrap gap-2">
            <a className="rounded border border-slate-500 px-3 py-2 text-sm" href={`tel:${telefono}`}>Llamar</a>
            {telefonoWA && <a className="rounded border border-emerald-700 px-3 py-2 text-sm text-emerald-300"
              href={`https://wa.me/${telefonoWA}`} target="_blank" rel="noreferrer">WhatsApp</a>}
          </div>
        </section>

        <FlujoOrden estado={orden.estado} />

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <strong>Equipos y fallas reportadas:</strong>
            <ul className="mt-1 grid gap-2">
              {equiposDeOrden(orden).map((equipo, indice) => (
                  <li key={`${indice}-${equipo.equipo}`} className="rounded-lg border border-slate-700 p-3">
                    <p className="font-medium">{indice + 1}. {equipo.cantidad} × {equipo.equipo}</p>
                    <p className="mt-1 text-sm text-slate-300"><strong>Falla:</strong> {equipo.falla}</p>
                    {equipo.detalles && <p className="mt-1 text-sm text-slate-400"><strong>Detalles al recibir:</strong> {equipo.detalles}</p>}
                  </li>
                ))}
            </ul>
          </div>
          <p><strong>Prioridad:</strong><br />{orden.prioridad === 'alta' ? 'Alta' : 'Normal'}</p>
          <p><strong>Recibido:</strong><br />{fechaTexto(orden.creadoEn)}</p>
          <p><strong>Fecha estimada:</strong><br />{fechaTexto(orden.fechaEstimada)}</p>
          {!verHistorial && <p><strong>Presupuesto:</strong><br />{orden.presupuesto === null ? 'Pendiente' : formatearCOP(orden.presupuesto)}</p>}
          {verHistorial && <p><strong>Técnico asignado:</strong><br />{orden.tecnicoNombre || 'Sin asignar'}</p>}
        </div>

        {verHistorial && <FinanzasOrden
          ordenId={orden.id}
          presupuesto={orden.presupuesto}
          totalAbonado={orden.totalAbonado ?? 0}
          ocupado={ocupado}
          mostrarPagos={mostrarPagos}
          esAdmin={esAdmin}
          onGuardarPresupuesto={valor => onGuardarPresupuesto(orden, valor)}
          onRegistrarAbono={(monto, tipo) => onRegistrarAbono(orden, monto, tipo)}
          onEditarAbono={(abonoId, monto) => onEditarAbono(orden, abonoId, monto)} />}

        <section className="grid gap-2 rounded-lg border border-orange-500/25 bg-orange-500/5 p-3">
          <p><strong>ID físico del equipo:</strong> <span className="font-mono font-bold text-orange-300">{codigoCortoOrden(orden.numero)}</span></p>
          {orden.equipoRecibidoPorNombre && orden.equipoRecibidoEn
            ? <p className="text-sm text-emerald-300">
              Equipo recibido por {orden.equipoRecibidoPorNombre} · {fechaHoraTexto(orden.equipoRecibidoEn)}
            </p>
            : editable
              ? <button type="button" className="boton justify-self-start" disabled={ocupado}
                onClick={() => onConfirmarRecepcion(orden)}>
                {ocupado ? 'Registrando…' : 'Confirmar que recibí este equipo'}
              </button>
              : orden.tecnicoId !== undefined && <p className="text-sm text-slate-400">El técnico aún no ha confirmado que recibió el equipo.</p>}
          <p className="text-xs text-slate-400">Escribe el ID en una cinta removible y colócala en el estuche, no sobre el equipo.</p>
        </section>

        {editable && acciones.length > 0 && <div className="grid gap-3 border-t border-slate-700 pt-3">
          <label>{acciones.some(accion => requiereDetalle(accion.estado))
            ? 'Detalle de trabajo o repuesto (requerido para solicitar o marcar no reparable)'
            : 'Comentario del trabajo (opcional)'}
            <textarea className="campo min-h-20" maxLength={500} value={comentario}
              onChange={e => setComentario(e.target.value)}
              placeholder="Describe el repuesto que hace falta o por qué no es reparable" />
          </label>
          <div className="flex flex-wrap gap-2">
            {acciones.map(accion =>
              <button key={accion.estado}
                className={`boton${accion.estado === 'no_reparable' ? ' boton--peligro' : accion.estado === 'esperando_repuesto' ? ' boton--aviso' : ''}`}
                disabled={ocupado || (requiereDetalle(accion.estado) && !comentario.trim())}
                onClick={() => onCambiarEstado(orden, accion.estado, comentario)}>
                {ocupado ? 'Guardando…' : accion.texto}
              </button>)}
          </div>
        </div>}

        {orden.estado === 'listo' && <p className="text-sm text-emerald-300">La recepción registrará la entrega al cliente.</p>}
        {orden.estado === 'no_reparable' && <p className="alerta alerta--roja text-sm">La orden queda pendiente de devolución por recepción.</p>}
        {mostrarNotas && <details className="border-t border-slate-700 pt-3">
          <summary className="cursor-pointer font-medium text-orange-300">
            Notas personales{nota ? ' · Nota guardada' : ''} <span className="text-sm text-slate-400">(solo tú las ves)</span>
          </summary>
          <div className="mt-3 grid gap-3">
            {editable
              ? <>
                <textarea className="campo min-h-24" maxLength={2000} value={nota}
                  onChange={e => setNota(e.target.value)} placeholder="Anota observaciones para tu seguimiento" />
                <div className="flex flex-wrap gap-2">
                  <button className="boton" disabled={ocupado} onClick={() => onGuardarRegistro(orden, nota, archivado)}>
                    {ocupado ? 'Guardando…' : 'Guardar nota'}
                  </button>
                  {archivado
                    ? <button className="rounded border border-slate-500 px-4 py-2" disabled={ocupado}
                      onClick={() => onGuardarRegistro(orden, nota, false)}>Restaurar a mis órdenes</button>
                    : orden.estado === 'entregado' && <button className="rounded border border-slate-500 px-4 py-2" disabled={ocupado}
                      onClick={() => onGuardarRegistro(orden, nota, true)}>Archivar</button>}
                </div>
              </>
              : <div className="whitespace-pre-wrap rounded border border-slate-700 p-3 text-sm text-slate-300">
                {nota || 'Sin nota personal guardada.'}
                <p className="mt-2 text-slate-500">Esta orden ya no está asignada a tu usuario; el registro es de solo lectura.</p>
              </div>}
          </div>
        </details>}
        {verHistorial && abierta && <HistorialOrden id={orden.id} />}
        {verHistorial && abierta && <HistorialCustodia id={orden.id} codigo={codigoCortoOrden(orden.numero)} />}
      </div>
    </details>
  )
}

export default function Tecnico() {
  const { user, perfil } = useSesion()
  const puedeVerTodas = perfil?.rol === 'admin' || perfil?.rol === 'recepcion'
  const esTecnico = perfil?.rol === 'tecnico'
  const [ordenes, setOrdenes] = useState<Orden[] | null>(null)
  const [registros, setRegistros] = useState<Record<string, RegistroTecnico> | null>(null)
  const [avisoOrdenes, setAvisoOrdenes] = useState('')
  const [avisoRegistros, setAvisoRegistros] = useState('')
  const [avisoAccion, setAvisoAccion] = useState('')
  const [ordenOcupada, setOrdenOcupada] = useState('')
  const [busqueda, setBusqueda] = useState('')
  const [pestana, setPestana] = useState<'asignadas' | 'repuestos' | 'no_reparables' | 'entregadas' | 'archivo'>('asignadas')

  useEffect(() => {
    if (!user || (!puedeVerTodas && !esTecnico)) {
      setOrdenes([])
      return
    }
    const consulta = puedeVerTodas
      ? query(collection(db, 'repairOrders'))
      : query(collection(db, 'repairOrders'), where('tecnicoId', '==', user.uid))
    return onSnapshot(consulta,
      snapshot => {
        setOrdenes(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as Orden))
          .sort((a, b) => {
            const fechaA = a.actualizadoEn instanceof Timestamp ? a.actualizadoEn.toMillis() : a.actualizadoEn?.getTime() ?? 0
            const fechaB = b.actualizadoEn instanceof Timestamp ? b.actualizadoEn.toMillis() : b.actualizadoEn?.getTime() ?? 0
            return fechaB - fechaA
          }))
        setAvisoOrdenes('')
      },
      error => {
        console.error('No se pudieron cargar las órdenes asignadas.', error)
        setOrdenes([])
        setAvisoOrdenes(`${esTecnico ? 'No se pudieron cargar tus órdenes' : 'No se pudieron cargar las órdenes del taller'}. Verifica que se hayan publicado las reglas actualizadas de Firestore.`)
      })
  }, [user, puedeVerTodas, esTecnico])

  useEffect(() => {
    if (!user || !esTecnico) {
      setRegistros({})
      return
    }
    return onSnapshot(collection(db, 'users', user.uid, 'technicianEntries'),
      snapshot => {
        setRegistros(Object.fromEntries(snapshot.docs.map(d =>
          [d.id, { id: d.id, ...d.data() } as RegistroTecnico])))
        setAvisoRegistros('')
      },
      error => {
        console.error('No se pudieron cargar las notas y el archivo personal.', error)
        setRegistros({})
        setAvisoRegistros('No se pudieron cargar tus notas o archivo. Verifica las reglas actualizadas de Firestore.')
      })
  }, [user, esTecnico])

  const ordenesVisibles = useMemo(() => {
    const termino = normalizar(busqueda)
    const asignadas = ordenes ?? []
    const idsAsignados = new Set(asignadas.map(orden => orden.id))
    const archivoGuardado = Object.values(registros ?? {})
      .filter(registro => registro.archivado && !idsAsignados.has(registro.id))
      .map(registro => ({ id: registro.id, ...registro.resumen } as Orden))
    return [...asignadas, ...archivoGuardado].filter(orden => {
      if (!esTecnico) {
        if (!termino) return true
        return [
          orden.numero,
          codigoCortoOrden(orden.numero),
          orden.clienteNombre,
          orden.clienteCorreo ?? '',
          orden.clienteTelefono,
          orden.clienteId ?? '',
          codigoCliente(orden.clienteId ?? ''),
          orden.equipo,
          orden.falla,
          orden.tecnicoNombre ?? '',
        ].some(valor => normalizar(valor).includes(termino))
      }
      if (termino && normalizar(codigoCortoOrden(orden.numero)) === termino) return true
      const estaArchivada = registros?.[orden.id]?.archivado === true && orden.estado === 'entregado'
      const entregada = orden.estado === 'entregado'
      if (pestana === 'asignadas' && (estaArchivada || entregada
        || orden.estado === 'no_reparable' || orden.estado === 'esperando_repuesto')) return false
      if (pestana === 'repuestos' && (estaArchivada || orden.estado !== 'esperando_repuesto')) return false
      if (pestana === 'no_reparables' && (estaArchivada || orden.estado !== 'no_reparable')) return false
      if (pestana === 'entregadas' && (estaArchivada || !entregada)) return false
      if (pestana === 'archivo' && !estaArchivada) return false
      if (!termino) return true
      return [
        orden.numero,
        codigoCortoOrden(orden.numero),
        orden.clienteNombre,
        orden.clienteCorreo ?? '',
        orden.clienteTelefono,
        orden.clienteId ?? '',
        codigoCliente(orden.clienteId ?? ''),
        orden.equipo,
        orden.falla,
      ].some(valor => normalizar(valor).includes(termino))
    })
  }, [ordenes, registros, busqueda, pestana, esTecnico])

  const idsAsignados = new Set((ordenes ?? []).map(orden => orden.id))
  const cantidadArchivadas = Object.values(registros ?? {}).filter(registro => registro.archivado).length
  const cantidadAsignadas = (ordenes ?? []).filter(orden =>
    orden.estado !== 'entregado' && orden.estado !== 'no_reparable'
    && orden.estado !== 'esperando_repuesto' && !registros?.[orden.id]?.archivado).length
  const cantidadRepuestos = (ordenes ?? []).filter(orden =>
    orden.estado === 'esperando_repuesto' && !registros?.[orden.id]?.archivado).length
  const cantidadNoReparables = (ordenes ?? []).filter(orden =>
    orden.estado === 'no_reparable' && !registros?.[orden.id]?.archivado).length
  const cantidadEntregadas = (ordenes ?? []).filter(orden =>
    orden.estado === 'entregado' && !registros?.[orden.id]?.archivado).length

  async function cambiarEstado(orden: Orden, estadoNuevo: Estado, comentario: string) {
    if (!user || !perfil) {
      setAvisoAccion('La sesión no está disponible. Vuelve a iniciar sesión.')
      return
    }
    if ((estadoNuevo === 'esperando_repuesto' || estadoNuevo === 'no_reparable') && !comentario.trim()) {
      setAvisoAccion(estadoNuevo === 'esperando_repuesto'
        ? 'Describe el repuesto que hace falta antes de enviar la solicitud.'
        : 'Explica por qué el equipo no tiene una reparación viable.')
      return
    }
    setOrdenOcupada(orden.id)
    setAvisoAccion('')
    const ordenRef = doc(db, 'repairOrders', orden.id)
    const historialRef = doc(collection(db, 'repairOrders', orden.id, 'history'))
    const alertaRef = doc(db, 'adminNotifications', historialRef.id)
    try {
      const cambio = await runTransaction(db, async transaction => {
        const snapshot = await transaction.get(ordenRef)
        if (!snapshot.exists() || snapshot.data().tecnicoId !== user.uid) {
          throw new Error('La orden ya no está asignada a tu usuario.')
        }
        const actual = snapshot.data()
        const estadoAnterior = actual.estado as Estado
        if (!accionesPorEstado[estadoAnterior]?.some(accion => accion.estado === estadoNuevo)) {
          throw new Error('El cambio de estado ya no está disponible.')
        }
        const ahora = serverTimestamp()
        transaction.update(ordenRef, {
          estado: estadoNuevo,
          actualizadoEn: ahora,
          ultimaHistoriaId: historialRef.id,
        })
        transaction.set(historialRef, {
          estadoAnterior,
          estadoNuevo,
          usuarioId: user.uid,
          usuarioNombre: perfil.nombre,
          comentario: comentario.trim(),
          creadoEn: ahora,
        })
        return {
          numero: actual.numero as string,
          equipo: actual.equipo as string,
          estadoAnterior,
          codigoSeguimiento: actual.codigoSeguimiento as string | undefined,
          fechaEstimada: actual.fechaEstimada ?? null,
        }
      })
      const fallosSecundarios: string[] = []
      if (cambio.codigoSeguimiento) {
        try {
          await setDoc(doc(db, 'publicOrderStatus', cambio.codigoSeguimiento), {
            orderId: orden.id,
            numero: cambio.numero,
            equipo: cambio.equipo,
            estado: estadoNuevo,
            fechaEstimada: cambio.fechaEstimada,
            actualizadoEn: serverTimestamp(),
          })
        } catch (error) {
          console.error(`El estado se actualizó, pero no se pudo sincronizar el seguimiento público de ${orden.numero}.`, error)
          fallosSecundarios.push(`No se pudo actualizar el seguimiento público. ${error instanceof Error ? error.message : String(error)}`)
        }
      }
      try {
        await setDoc(alertaRef, {
          orderId: orden.id,
          numero: cambio.numero,
          equipo: cambio.equipo,
          estadoAnterior: cambio.estadoAnterior,
          estadoNuevo,
          tipo: estadoNuevo === 'esperando_repuesto'
            ? 'repuesto'
            : estadoNuevo === 'no_reparable' ? 'no_reparable' : 'estado',
          detalle: comentario.trim(),
          usuarioNombre: perfil.nombre,
          creadoEn: serverTimestamp(),
          leida: false,
          atendida: false,
        })
      } catch (error) {
        console.error(`El estado se actualizó, pero no se pudo registrar la alerta de ${orden.numero}.`, error)
        fallosSecundarios.push(`No se pudo guardar la alerta para recepción y administración. ${error instanceof Error ? error.message : String(error)}`)
      }
      setAvisoAccion(fallosSecundarios.length
        ? `El estado de ${orden.numero} se actualizó a ${ETIQUETAS_ESTADO[estadoNuevo]}, pero ${fallosSecundarios.join(' ')}`
        : `La orden ${orden.numero} ahora está: ${ETIQUETAS_ESTADO[estadoNuevo]}.`)
    } catch (error) {
      console.error(`No se pudo actualizar la orden ${orden.numero}.`, error)
      setAvisoAccion(error instanceof Error && error.message.startsWith('La orden')
        ? error.message
        : `No se pudo actualizar el estado. Verifica que el técnico siga asignado y que las reglas actuales estén publicadas. ${error instanceof Error ? error.message : String(error)}`)
    } finally {
      setOrdenOcupada('')
    }
  }

  async function confirmarRecepcion(orden: Orden) {
    if (!user || !perfil || !esTecnico) {
      setAvisoAccion('Solo el técnico asignado puede confirmar la recepción del equipo.')
      return
    }
    setOrdenOcupada(orden.id)
    setAvisoAccion('')
    try {
      await runTransaction(db, async transaction => {
        const ordenRef = doc(db, 'repairOrders', orden.id)
        const custodiaRef = doc(collection(db, 'repairOrders', orden.id, 'custody'))
        const snapshot = await transaction.get(ordenRef)
        if (!snapshot.exists() || snapshot.data().tecnicoId !== user.uid) {
          throw new Error('La orden ya no está asignada a tu usuario.')
        }
        if (snapshot.data().equipoRecibidoPorId) {
          throw new Error('La recepción del equipo ya fue confirmada.')
        }
        const recibidoEn = serverTimestamp()
        transaction.update(ordenRef, {
          equipoRecibidoPorId: user.uid,
          equipoRecibidoPorNombre: perfil.nombre,
          equipoRecibidoEn: recibidoEn,
          actualizadoEn: serverTimestamp(),
        })
        transaction.set(custodiaRef, {
          tecnicoId: user.uid,
          tecnicoNombre: perfil.nombre,
          recibidoEn,
        })
      })
      setAvisoAccion(`Recepción del equipo ${codigoCortoOrden(orden.numero)} registrada.`)
    } catch (error) {
      console.error(`No se pudo confirmar la recepción del equipo ${orden.numero}.`, error)
      setAvisoAccion(error instanceof Error && error.message.startsWith('La ')
        ? error.message
        : 'No se pudo confirmar la recepción. Verifica las reglas de Firestore y tu conexión.')
    } finally {
      setOrdenOcupada('')
    }
  }

  async function guardarPresupuesto(orden: Orden, presupuesto: number | null) {
    if (!user || !perfil || (!puedeVerTodas && (!esTecnico || !idsAsignados.has(orden.id)))) {
      setAvisoAccion('No tienes permiso para editar el presupuesto de esta orden.')
      return false
    }
    if (esTecnico && orden.estado === 'entregado') {
      setAvisoAccion('No puedes cambiar el estimado de una orden entregada.')
      return false
    }
    setOrdenOcupada(orden.id)
    setAvisoAccion('')
    const ordenRef = doc(db, 'repairOrders', orden.id)
    const alertaRef = doc(collection(db, 'adminNotifications'))
    try {
      const resultado = await runTransaction(db, async transaction => {
        const snapshot = await transaction.get(ordenRef)
        if (!snapshot.exists()) throw new Error('La orden ya no existe.')
        const actual = snapshot.data()
        if (esTecnico && actual.tecnicoId !== user.uid) {
          throw new Error('La orden ya no está asignada a tu usuario.')
        }
        if (esTecnico && actual.estado === 'entregado') {
          throw new Error('No puedes cambiar el estimado de una orden entregada.')
        }
        const valorAnterior = actual.presupuesto ?? null
        if (valorAnterior === presupuesto) return { cambio: false, numero: actual.numero as string }
        const ahora = serverTimestamp()
        transaction.update(ordenRef, {
          presupuesto,
          actualizadoEn: ahora,
          ...(esTecnico ? { ultimaAlertaPresupuestoId: alertaRef.id } : {}),
        })
        if (esTecnico) {
          transaction.set(alertaRef, {
            orderId: orden.id,
            numero: actual.numero,
            equipo: actual.equipo,
            estadoAnterior: actual.estado,
            estadoNuevo: actual.estado,
            tipo: 'presupuesto',
            detalle: `Presupuesto actualizado: ${valorAnterior === null ? 'pendiente' : formatearCOP(valorAnterior)} → ${presupuesto === null ? 'pendiente' : formatearCOP(presupuesto)}.`,
            usuarioNombre: perfil.nombre,
            usuarioId: user.uid,
            presupuesto,
            creadoEn: ahora,
            leida: false,
            atendida: false,
          })
        }
        return { cambio: true, numero: actual.numero as string }
      })
      setAvisoAccion(resultado.cambio
        ? `Presupuesto de ${orden.numero} actualizado${esTecnico ? '; se notificó a recepción y administración.' : '.'}`
        : `El presupuesto de ${orden.numero} no tuvo cambios.`)
      return true
    } catch (error) {
      console.error(`No se pudo actualizar el presupuesto de ${orden.numero}.`, error)
      setAvisoAccion(error instanceof Error && error.message.startsWith('La orden')
        ? error.message
        : `No se pudo actualizar el presupuesto. ${error instanceof Error ? error.message : 'Verifica las reglas de Firestore y tu conexión.'}`)
      return false
    } finally {
      setOrdenOcupada('')
    }
  }

  async function registrarAbono(orden: Orden, monto: number, tipo: TipoPago = 'abono') {
    if (!user || !perfil || !puedeVerTodas) {
      setAvisoAccion('No tienes permiso para registrar abonos en esta orden.')
      return false
    }
    if (!Number.isSafeInteger(monto) || monto <= 0) {
      setAvisoAccion('El abono debe ser un valor mayor que cero, en pesos enteros.')
      return false
    }
    setOrdenOcupada(orden.id)
    setAvisoAccion('')
    try {
      const pago = await runTransaction(db, async transaction => {
        const ordenRef = doc(db, 'repairOrders', orden.id)
        const abonoRef = doc(collection(db, 'repairOrders', orden.id, 'payments'))
        const snapshot = await transaction.get(ordenRef)
        if (!snapshot.exists()) throw new Error('La orden ya no existe.')
        const actual = snapshot.data()
        const totalActual = actual.totalAbonado ?? 0
        const totalNuevo = totalActual + monto
        if (!Number.isSafeInteger(totalActual) || totalActual < 0 || !Number.isSafeInteger(totalNuevo)) {
          throw new Error('El total abonado no es válido.')
        }

        transaction.update(ordenRef, {
          totalAbonado: totalNuevo,
          ultimoAbonoId: abonoRef.id,
          actualizadoEn: serverTimestamp(),
        })
        transaction.set(abonoRef, {
          monto,
          usuarioId: user.uid,
          usuarioNombre: perfil.nombre,
          tipo,
          creadoEn: serverTimestamp(),
        })
        return {
          totalNuevo,
          presupuesto: typeof actual.presupuesto === 'number' ? actual.presupuesto : null,
          numero: actual.numero as string,
        }
      })
      if (tipo === 'pago_completo') {
        setAvisoAccion(`Pago completo de ${pago.numero} registrado. El comprobante ya refleja el total cancelado; puedes enviarlo manualmente desde Comprobante.`)
      } else if (pago.presupuesto !== null && pago.totalNuevo >= pago.presupuesto) {
        setAvisoAccion(`El último abono completó el pago de ${pago.numero}. El comprobante ya refleja el total cancelado; puedes enviarlo manualmente desde Comprobante.`)
      } else {
        setAvisoAccion(`Abono de ${formatearCOP(monto)} registrado en ${orden.numero}.`)
      }
      return true
    } catch (error) {
      console.error(`No se pudo registrar el abono de la orden ${orden.numero}.`, error)
      setAvisoAccion(error instanceof Error && error.message.startsWith('La ')
        ? error.message
        : 'No se pudo registrar el abono. Verifica las reglas de Firestore y tu conexión.')
      return false
    } finally {
      setOrdenOcupada('')
    }
  }

  async function editarAbono(orden: Orden, abonoId: string, monto: number) {
    if (!user || perfil?.rol !== 'admin') {
      setAvisoAccion('Solo administración puede corregir pagos registrados.')
      return false
    }
    if (!Number.isSafeInteger(monto) || monto <= 0) {
      setAvisoAccion('El monto corregido debe ser un valor entero mayor que cero.')
      return false
    }
    setOrdenOcupada(orden.id)
    setAvisoAccion('')
    try {
      await runTransaction(db, async transaction => {
        const ordenRef = doc(db, 'repairOrders', orden.id)
        const abonoRef = doc(db, 'repairOrders', orden.id, 'payments', abonoId)
        const [ordenSnapshot, abonoSnapshot] = await Promise.all([
          transaction.get(ordenRef),
          transaction.get(abonoRef),
        ])
        if (!ordenSnapshot.exists() || !abonoSnapshot.exists()) {
          throw new Error('La orden o el pago ya no existen.')
        }
        const datosOrden = ordenSnapshot.data()
        const datosAbono = abonoSnapshot.data()
        const totalAnterior = typeof datosOrden.totalAbonado === 'number' ? datosOrden.totalAbonado : 0
        const totalNuevo = totalAnterior - datosAbono.monto + monto
        if (!Number.isSafeInteger(totalNuevo) || totalNuevo < 0
          || (typeof datosOrden.presupuesto === 'number' && totalNuevo > datosOrden.presupuesto)) {
          throw new Error('El nuevo monto dejaría un total de pagos inválido para el presupuesto.')
        }
        transaction.update(ordenRef, {
          totalAbonado: totalNuevo,
          ultimoAbonoId: abonoId,
          actualizadoEn: serverTimestamp(),
        })
        transaction.update(abonoRef, {
          monto,
          editadoEn: serverTimestamp(),
          editadoPorId: user.uid,
          editadoPorNombre: perfil.nombre,
        })
      })
      setAvisoAccion(`El pago de ${orden.numero} fue corregido y el total abonado se recalculó.`)
      return true
    } catch (error) {
      console.error(`No se pudo corregir el pago de ${orden.numero}.`, error)
      setAvisoAccion(error instanceof Error
        ? error.message
        : 'No se pudo corregir el pago. Verifica las reglas de Firestore y tu conexión.')
      return false
    } finally {
      setOrdenOcupada('')
    }
  }

  async function guardarRegistro(orden: Orden, nota: string, archivado: boolean) {
    if (!user) {
      setAvisoAccion('La sesión no está disponible. Vuelve a iniciar sesión.')
      return
    }
    if (archivado && orden.estado !== 'entregado') {
      setAvisoAccion('Solo puedes archivar órdenes entregadas.')
      return
    }
    setOrdenOcupada(orden.id)
    setAvisoAccion('')
    try {
      await setDoc(doc(db, 'users', user.uid, 'technicianEntries', orden.id), {
        archivado,
        nota: nota.trim(),
        resumen: {
          numero: orden.numero,
          clienteNombre: orden.clienteNombre,
          clienteCorreo: orden.clienteCorreo ?? '',
          clienteTelefono: orden.clienteTelefono,
          clienteId: orden.clienteId ?? '',
          equipo: orden.equipo,
          falla: orden.falla,
          equipos: equiposDeOrden(orden),
          estado: orden.estado,
          prioridad: orden.prioridad,
          fechaEstimada: orden.fechaEstimada ?? null,
          presupuesto: orden.presupuesto ?? null,
          totalAbonado: orden.totalAbonado ?? 0,
          creadoEn: orden.creadoEn,
        },
        actualizadoEn: serverTimestamp(),
      })
      setAvisoAccion(archivado ? `La orden ${orden.numero} se guardó en tu archivo personal.` : 'Nota o archivo actualizado.')
    } catch (error) {
      console.error(`No se pudo guardar la nota o el archivo de ${orden.numero}.`, error)
      setAvisoAccion('No se pudo guardar. Verifica las reglas de Firestore y que la orden siga asignada a ti.')
    } finally {
      setOrdenOcupada('')
    }
  }

  return (
    <section className="grid gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Estación técnica</p>
          <h1 className="mt-2 text-3xl font-bold">{esTecnico ? 'Mi espacio de trabajo' : 'Órdenes del taller'}</h1>
          <p className="mt-1 text-sm text-stone-400">{esTecnico
            ? `Hola, ${perfil?.nombre}. Actualiza el flujo y deja alertas claras para recepción.`
            : 'Consulta los detalles y el historial de todas las órdenes.'}</p>
        </div>
      </div>

      {esTecnico
        ? <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <div className="panel"><p className="eyebrow">En proceso</p><p className="mt-2 text-2xl font-bold">{cantidadAsignadas}</p></div>
          <div className="panel border-yellow-500/30"><p className="eyebrow text-yellow-300">Repuestos</p><p className="mt-2 text-2xl font-bold">{cantidadRepuestos}</p></div>
          <div className="panel border-red-500/30"><p className="eyebrow text-red-300">No reparables</p><p className="mt-2 text-2xl font-bold">{cantidadNoReparables}</p></div>
          <div className="panel"><p className="eyebrow">Archivo personal</p><p className="mt-2 text-2xl font-bold">{cantidadArchivadas}</p></div>
        </div>
        : <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <div className="panel"><p className="eyebrow">Órdenes</p><p className="mt-2 text-2xl font-bold">{ordenes?.length ?? 0}</p></div>
          <div className="panel"><p className="eyebrow">Sin técnico</p><p className="mt-2 text-2xl font-bold">{(ordenes ?? []).filter(orden => !orden.tecnicoId).length}</p></div>
          <div className="panel"><p className="eyebrow">En proceso</p><p className="mt-2 text-2xl font-bold">{(ordenes ?? []).filter(orden => ['diagnostico', 'reparacion'].includes(orden.estado)).length}</p></div>
          <div className="panel border-yellow-500/30"><p className="eyebrow text-yellow-300">Pendientes de entrega</p><p className="mt-2 text-2xl font-bold">{(ordenes ?? []).filter(orden => ['listo', 'no_reparable'].includes(orden.estado)).length}</p></div>
        </div>}

      <label>{esTecnico ? 'Buscar en tus órdenes y archivo' : 'Buscar en todas las órdenes'}
        <input className="campo" type="search" value={busqueda}
          onChange={e => setBusqueda(e.target.value)}
          placeholder="ID de cinta, recibo, cliente, teléfono, correo, equipo o falla" />
      </label>

      {esTecnico && <div className="flex flex-wrap gap-2" role="tablist" aria-label="Órdenes del técnico">
        <button role="tab" aria-selected={pestana === 'asignadas'}
          className="boton--filtro" onClick={() => setPestana('asignadas')}>En proceso ({cantidadAsignadas})</button>
        <button role="tab" aria-selected={pestana === 'repuestos'}
          className="boton--filtro" onClick={() => setPestana('repuestos')}>Repuestos ({cantidadRepuestos})</button>
        <button role="tab" aria-selected={pestana === 'no_reparables'}
          className="boton--filtro" onClick={() => setPestana('no_reparables')}>No reparables ({cantidadNoReparables})</button>
        <button role="tab" aria-selected={pestana === 'entregadas'}
          className="boton--filtro"
          onClick={() => setPestana('entregadas')}>Entregadas ({cantidadEntregadas})</button>
        <button role="tab" aria-selected={pestana === 'archivo'}
          className="boton--filtro"
          onClick={() => setPestana('archivo')}>Archivo personal ({cantidadArchivadas})</button>
      </div>}

      {avisoOrdenes && <p role="alert" className="text-amber-300">{avisoOrdenes}</p>}
      {avisoRegistros && <p role="alert" className="text-amber-300">{avisoRegistros}</p>}
      {avisoAccion && <p role="status" className="text-orange-300">{avisoAccion}</p>}

      {ordenes === null || registros === null ? <p>{esTecnico ? 'Cargando tus órdenes y datos personales…' : 'Cargando las órdenes del taller…'}</p>
        : ordenesVisibles.length === 0
          ? <div className="panel text-slate-400">
            {busqueda
              ? esTecnico
                ? 'No se encontraron órdenes para esa búsqueda en esta pestaña.'
                : 'No hay órdenes que coincidan con esa búsqueda.'
              : !esTecnico
                ? 'No hay órdenes registradas en el taller.'
                : pestana === 'archivo'
                ? 'Tu archivo personal está vacío. Puedes archivar una orden desde la pestaña Entregadas.'
                : pestana === 'repuestos'
                  ? 'No tienes solicitudes de repuestos pendientes.'
                  : pestana === 'no_reparables'
                    ? 'No tienes equipos marcados como no reparables.'
                : pestana === 'entregadas'
                  ? 'No tienes órdenes entregadas pendientes de archivar.'
                  : 'No tienes órdenes activas asignadas por ahora.'}
          </div>
          : <div className="grid gap-4">
            {ordenesVisibles.map(orden =>
              <TarjetaOrden key={orden.id} orden={orden} registro={registros[orden.id]}
                editable={esTecnico === true && idsAsignados.has(orden.id)}
                mostrarNotas={esTecnico === true}
                verHistorial={puedeVerTodas || (esTecnico === true && idsAsignados.has(orden.id))}
                ocupado={ordenOcupada === orden.id}
                onCambiarEstado={cambiarEstado} onGuardarRegistro={guardarRegistro}
                onConfirmarRecepcion={confirmarRecepcion}
                onGuardarPresupuesto={guardarPresupuesto}
                onRegistrarAbono={registrarAbono}
                onEditarAbono={editarAbono}
                mostrarPagos={puedeVerTodas}
                esAdmin={perfil?.rol === 'admin'} />)}
          </div>}
    </section>
  )
}
