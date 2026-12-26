import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  collection, doc, onSnapshot, orderBy, query, runTransaction, serverTimestamp, Timestamp, updateDoc, where,
} from 'firebase/firestore'
import { jsPDF } from 'jspdf'
import QRCode from 'qrcode'
import { db } from './firebase'
import { useSesion } from './auth'
import { codigoCortoOrden, nombreArchivoSeguro, nuevoCodigoSeguimiento, numeroWhatsApp } from './formatos'
import { CLASES_ESTADO, ETIQUETAS_ESTADO, type EstadoOrden } from './estados'

interface Cliente {
  id: string
  nombre: string
  telefono: string
  correo: string
}

function fechaHoraTexto(valor: Timestamp | Date | null) {
  if (!valor) return 'Registrando…'
  const fecha = valor instanceof Timestamp ? valor.toDate() : valor
  return new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium', timeStyle: 'short' }).format(fecha)
}

interface Orden {
  id: string
  numero: string
  codigoSeguimiento?: string
  clienteId: string
  clienteNombre: string
  clienteCorreo: string
  clienteTelefono: string
  equipo: string
  falla: string
  tecnicoId: string | null
  tecnicoNombre: string | null
  equipoRecibidoPorId?: string | null
  equipoRecibidoPorNombre?: string | null
  equipoRecibidoEn?: Timestamp | null
  estado: EstadoOrden
  prioridad: string
  fechaEstimada: Timestamp | Date | null
  presupuesto: number | null
  totalAbonado?: number
  creadoEn: Timestamp | Date
}

interface Abono {
  id: string
  monto: number
  usuarioNombre: string
  creadoEn: Timestamp | Date | null
}

interface Tecnico {
  id: string
  nombre: string
  activo: boolean
}

const formularioInicial = {
  clienteId: '',
  equipo: '',
  falla: '',
  prioridad: 'normal',
  fechaEstimada: '',
  presupuesto: '',
}

function fechaTexto(valor: Timestamp | Date | null | undefined) {
  if (!valor) return 'Sin definir'
  const fecha = valor instanceof Timestamp ? valor.toDate() : valor
  return new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium' }).format(fecha)
}

function saldoFinanciero(presupuesto: number | null, totalAbonado: number) {
  if (presupuesto === null) return { etiqueta: 'Saldo pendiente', valor: 'Presupuesto pendiente' }
  const saldo = presupuesto - totalAbonado
  return {
    etiqueta: saldo < 0 ? 'Excedente abonado' : 'Saldo pendiente',
    valor: new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 })
      .format(Math.abs(saldo)),
  }
}

const formatoCOP = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 })

function tokensDe(texto: string) {
  return [...new Set(texto.toLocaleLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .split(/\s+/).filter(palabra => palabra.length > 1))]
}

function normalizar(texto: string) {
  return texto.toLocaleLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim()
}

export default function Ordenes() {
  const navigate = useNavigate()
  const { user, perfil } = useSesion()
  const [clientes, setClientes] = useState<Cliente[] | null>(null)
  const [tecnicos, setTecnicos] = useState<Tecnico[] | null>(null)
  const [ordenes, setOrdenes] = useState<Orden[] | null>(null)
  const [formulario, setFormulario] = useState(formularioInicial)
  const [busquedaCliente, setBusquedaCliente] = useState('')
  const [clientesSugeridosAbiertos, setClientesSugeridosAbiertos] = useState(false)
  const [clienteActivoIndex, setClienteActivoIndex] = useState(0)
  const [aviso, setAviso] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [ordenOcupada, setOrdenOcupada] = useState('')
  const [busqueda, setBusqueda] = useState('')
  const [filtroEstado, setFiltroEstado] = useState<'todas' | 'esperando_repuesto' | 'no_reparable' | 'listo' | 'entregado'>('todas')

  useEffect(() => onSnapshot(collection(db, 'customers'),
    snapshot => setClientes(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as Cliente))),
    error => {
      console.error('No se pudieron cargar los clientes para recepción.', error)
      setClientes([])
      setAviso('No se pudieron cargar los clientes. Verifica las reglas de Firestore y tu conexión.')
    }), [])

  useEffect(() => onSnapshot(query(collection(db, 'users'), where('rol', '==', 'tecnico')),
    snapshot => setTecnicos(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as Tecnico))),
    error => {
      console.error('No se pudieron cargar los técnicos.', error)
      setTecnicos([])
      setAviso('No se pudieron cargar los técnicos. Verifica las reglas de Firestore y tu conexión.')
    }), [])

  useEffect(() => onSnapshot(query(collection(db, 'repairOrders'), orderBy('creadoEn', 'desc')),
    snapshot => setOrdenes(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as Orden))),
    error => {
      console.error('No se pudieron cargar las órdenes.', error)
      setOrdenes([])
      setAviso('No se pudieron cargar las órdenes. Verifica las reglas de Firestore y tu conexión.')
    }), [])

  async function crearOrden(ev: FormEvent) {
    ev.preventDefault()
    setAviso('')
    const cliente = clientes?.find(c => c.id === formulario.clienteId)
    if (!cliente) {
      setAviso('Selecciona un cliente registrado.')
      return
    }
    if (!user || !perfil) {
      setAviso('La sesión no está disponible. Vuelve a iniciar sesión.')
      return
    }
    const presupuesto = formulario.presupuesto.trim() ? Number(formulario.presupuesto) : null
    if (presupuesto !== null && (!Number.isFinite(presupuesto) || presupuesto < 0)) {
      setAviso('El presupuesto debe ser un valor igual o mayor que cero.')
      return
    }

    setOcupado(true)
    const year = new Date().getFullYear()
    const contadorRef = doc(db, 'counters', String(year))
    const ordenRef = doc(collection(db, 'repairOrders'))
    const historialRef = doc(collection(db, 'repairOrders', ordenRef.id, 'history'))
    const codigoSeguimiento = nuevoCodigoSeguimiento()
    const estadoPublicoRef = doc(db, 'publicOrderStatus', codigoSeguimiento)
    try {
      await runTransaction(db, async transaction => {
        const contador = await transaction.get(contadorRef)
        const ultimo = contador.exists() ? contador.data().ultimo : 0
        if (!Number.isSafeInteger(ultimo) || ultimo < 0) {
          throw new Error('El consecutivo de órdenes no es válido.')
        }
        const consecutivo = ultimo + 1
        const numero = `REP-${year}-${String(consecutivo).padStart(5, '0')}`
        const fechaEstimada = formulario.fechaEstimada
          ? new Date(`${formulario.fechaEstimada}T12:00:00`)
          : null
        const ahora = serverTimestamp()

        transaction.set(contadorRef, { ultimo: consecutivo })
        transaction.set(ordenRef, {
          numero,
          codigoSeguimiento,
          clienteId: cliente.id,
          clienteNombre: cliente.nombre,
          clienteCorreo: cliente.correo ?? '',
          clienteTelefono: cliente.telefono,
          equipo: formulario.equipo.trim(),
          falla: formulario.falla.trim(),
          tecnicoId: null,
          tecnicoNombre: null,
          estado: 'recibido',
          prioridad: formulario.prioridad,
          fechaEstimada,
          presupuesto,
          totalAbonado: 0,
          ultimoAbonoId: null,
          searchTokens: tokensDe(`${numero} ${cliente.nombre} ${cliente.telefono} ${formulario.equipo} ${formulario.falla}`),
          creadoEn: ahora,
          actualizadoEn: ahora,
          ultimaHistoriaId: historialRef.id,
        })
        transaction.set(historialRef, {
          estadoAnterior: null,
          estadoNuevo: 'recibido',
          usuarioId: user.uid,
          usuarioNombre: perfil.nombre,
          comentario: 'Orden recibida en el taller.',
          creadoEn: ahora,
        })
        transaction.set(estadoPublicoRef, {
          orderId: ordenRef.id,
          numero,
          equipo: formulario.equipo.trim(),
          estado: 'recibido',
          fechaEstimada,
          actualizadoEn: ahora,
        })
      })
      navigate(`/ordenes/${ordenRef.id}/comprobante`)
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('El consecutivo')) {
        setAviso(error.message)
      } else {
        console.error('No se pudo crear la orden de reparación.', error)
        setAviso('No se pudo crear la orden. Verifica las reglas de Firestore y tu conexión.')
      }
    } finally {
      setOcupado(false)
    }
  }

  async function asignarTecnico(orden: Orden, tecnicoId: string) {
    const tecnico = tecnicos?.find(t => t.id === tecnicoId && t.activo)
    if (tecnicoId && !tecnico) {
      setAviso('Solo se pueden asignar técnicos activos.')
      return
    }
    if (orden.tecnicoId === (tecnico?.id ?? null)) {
      setAviso('La orden ya está asignada a ese técnico.')
      return
    }
    setOrdenOcupada(orden.id)
    setAviso('')
    try {
      await updateDoc(doc(db, 'repairOrders', orden.id), {
        tecnicoId: tecnico?.id ?? null,
        tecnicoNombre: tecnico?.nombre ?? null,
        equipoRecibidoPorId: null,
        equipoRecibidoPorNombre: null,
        equipoRecibidoEn: null,
        actualizadoEn: serverTimestamp(),
      })
      setAviso(tecnico ? `Orden asignada a ${tecnico.nombre}.` : 'Se quitó la asignación de técnico.')
    } catch (error) {
      console.error('No se pudo asignar el técnico a la orden.', error)
      setAviso('No se pudo asignar el técnico. Verifica las reglas de Firestore y que siga activo.')
    } finally {
      setOrdenOcupada('')
    }
  }

  async function marcarEntregada(orden: Orden) {
    if (!user || !perfil) {
      setAviso('La sesión no está disponible. Vuelve a iniciar sesión.')
      return
    }
    setOrdenOcupada(orden.id)
    setAviso('')
    const ordenRef = doc(db, 'repairOrders', orden.id)
    const historialRef = doc(collection(db, 'repairOrders', orden.id, 'history'))
    const alertaRef = doc(db, 'adminNotifications', historialRef.id)
    try {
      await runTransaction(db, async transaction => {
        const snapshot = await transaction.get(ordenRef)
        if (!snapshot.exists() || !['listo', 'no_reparable'].includes(snapshot.data().estado)) {
          throw new Error('La orden debe estar lista o marcada como no reparable para registrar su devolución.')
        }
        const actual = snapshot.data()
        const estadoAnterior = actual.estado as EstadoOrden
        const ahora = serverTimestamp()
        const codigoSeguimiento = actual.codigoSeguimiento as string | undefined
        transaction.update(ordenRef, {
          estado: 'entregado',
          actualizadoEn: ahora,
          ultimaHistoriaId: historialRef.id,
        })
        transaction.set(historialRef, {
          estadoAnterior,
          estadoNuevo: 'entregado',
          usuarioId: user.uid,
          usuarioNombre: perfil.nombre,
          comentario: 'Entrega registrada en recepción.',
          creadoEn: ahora,
        })
        if (codigoSeguimiento) {
          transaction.set(doc(db, 'publicOrderStatus', codigoSeguimiento), {
            orderId: orden.id,
            numero: actual.numero,
            equipo: actual.equipo,
            estado: 'entregado',
            fechaEstimada: actual.fechaEstimada ?? null,
            actualizadoEn: ahora,
          })
        }
        if (perfil.rol === 'recepcion') {
          transaction.set(alertaRef, {
            orderId: orden.id,
            numero: actual.numero,
            equipo: actual.equipo,
            estadoAnterior,
            estadoNuevo: 'entregado',
            tipo: 'estado',
            detalle: 'Devolución registrada por recepción.',
            usuarioNombre: perfil.nombre,
            creadoEn: ahora,
            leida: false,
            atendida: false,
          })
        }
      })
      setAviso(`La orden ${orden.numero} quedó marcada como entregada.`)
    } catch (error) {
      console.error('No se pudo registrar la entrega.', error)
      setAviso(error instanceof Error && error.message.startsWith('La orden debe')
        ? error.message
        : 'No se pudo registrar la entrega. Verifica las reglas de Firestore y tu conexión.')
    } finally {
      setOrdenOcupada('')
    }
  }

  async function reabrirPorGarantia(orden: Orden) {
    if (!user || !perfil) {
      setAviso('La sesión no está disponible. Vuelve a iniciar sesión.')
      return
    }
    setOrdenOcupada(orden.id)
    setAviso('')
    const ordenRef = doc(db, 'repairOrders', orden.id)
    const historialRef = doc(collection(db, 'repairOrders', orden.id, 'history'))
    try {
      await runTransaction(db, async transaction => {
        const snapshot = await transaction.get(ordenRef)
        if (!snapshot.exists() || snapshot.data().estado !== 'entregado') {
          throw new Error('Solo se pueden reabrir por garantía órdenes entregadas.')
        }
        const actual = snapshot.data()
        const ahora = serverTimestamp()
        transaction.update(ordenRef, {
          estado: 'diagnostico',
          actualizadoEn: ahora,
          ultimaHistoriaId: historialRef.id,
        })
        transaction.set(historialRef, {
          estadoAnterior: 'entregado',
          estadoNuevo: 'diagnostico',
          usuarioId: user.uid,
          usuarioNombre: perfil.nombre,
          comentario: 'Reapertura por garantía. Se conserva el número y el código de seguimiento de la orden.',
          creadoEn: ahora,
        })
        if (actual.codigoSeguimiento) {
          transaction.set(doc(db, 'publicOrderStatus', actual.codigoSeguimiento), {
            orderId: orden.id,
            numero: actual.numero,
            equipo: actual.equipo,
            estado: 'diagnostico',
            fechaEstimada: actual.fechaEstimada ?? null,
            actualizadoEn: ahora,
          })
        }
      })
      setAviso(`La orden ${orden.numero} se reabrió por garantía con su mismo código.`)
    } catch (error) {
      console.error(`No se pudo reabrir por garantía la orden ${orden.numero}.`, error)
      setAviso(error instanceof Error && error.message.startsWith('Solo se pueden')
        ? error.message
        : 'No se pudo reabrir la orden. Verifica las reglas de Firestore y tu conexión.')
    } finally {
      setOrdenOcupada('')
    }
  }

  const ordenesFiltradas = useMemo(() => (ordenes ?? []).filter(orden => {
    const texto = normalizar(busqueda)
    const coincideBusqueda = !texto || [
      orden.numero,
      codigoCortoOrden(orden.numero),
      orden.clienteNombre,
      orden.clienteTelefono,
      orden.equipo,
      orden.falla,
      orden.tecnicoNombre ?? '',
    ].some(valor => normalizar(valor).includes(texto))
    return coincideBusqueda && (filtroEstado === 'todas' || orden.estado === filtroEstado)
  }), [ordenes, busqueda, filtroEstado])

  const clienteSeleccionado = (clientes ?? []).find(cliente => cliente.id === formulario.clienteId)
  const clientesCoincidentes = useMemo(() => {
    const texto = normalizar(busquedaCliente)
    if (!texto) return []
    return (clientes ?? []).filter(cliente =>
      [cliente.nombre, cliente.telefono, cliente.correo, `CLI-${cliente.id}`]
        .some(valor => normalizar(valor).includes(texto)))
  }, [clientes, busquedaCliente])
  const clientesVisibles = clientesCoincidentes.slice(0, 8)

  const cantidadRepuestos = (ordenes ?? []).filter(orden => orden.estado === 'esperando_repuesto').length
  const cantidadNoReparables = (ordenes ?? []).filter(orden => orden.estado === 'no_reparable').length
  const cantidadListas = (ordenes ?? []).filter(orden => orden.estado === 'listo').length

  return (
    <section className="grid gap-5">
      <div>
        <p className="eyebrow">Control del taller</p>
        <h1 className="mt-2 text-3xl font-bold">Órdenes de reparación</h1>
        <p className="mt-1 text-sm text-stone-400">Un tablero vivo para seguir cada equipo desde la recepción hasta su devolución.</p>
      </div>

      <form onSubmit={crearOrden} className="panel grid gap-3 md:grid-cols-2">
        <div className="md:col-span-2">
          <label htmlFor="buscar-cliente">Cliente</label>
          {clienteSeleccionado ? (
            <div className="mt-1 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-orange-400/40 bg-orange-400/10 p-3">
              <div>
                <p className="font-medium">{clienteSeleccionado.nombre}</p>
                <p className="text-sm text-slate-400">
                  CLI-{clienteSeleccionado.id.toUpperCase()} · {clienteSeleccionado.telefono}
                </p>
              </div>
              <button type="button" className="boton-secundario"
                onClick={() => {
                  setFormulario({ ...formulario, clienteId: '' })
                  setBusquedaCliente('')
                  setClientesSugeridosAbiertos(false)
                }}>
                Cambiar cliente
              </button>
            </div>
          ) : (
            <div className="relative">
              <input id="buscar-cliente" className="campo" type="search" required
                autoComplete="off" disabled={clientes === null}
                placeholder={clientes === null ? 'Cargando clientes…' : 'Buscar por nombre, teléfono, correo o ID'}
                value={busquedaCliente}
                aria-autocomplete="list" aria-controls="sugerencias-clientes"
                aria-expanded={clientesSugeridosAbiertos && Boolean(busquedaCliente.trim())}
                aria-activedescendant={clientesSugeridosAbiertos && clientesVisibles.length
                  ? `sugerencia-cliente-${clienteActivoIndex}` : undefined}
                onFocus={() => setClientesSugeridosAbiertos(true)}
                onChange={e => {
                  setBusquedaCliente(e.target.value)
                  setFormulario({ ...formulario, clienteId: '' })
                  setClienteActivoIndex(0)
                  setClientesSugeridosAbiertos(true)
                }}
                onKeyDown={e => {
                  if (e.key === 'Escape') {
                    setClientesSugeridosAbiertos(false)
                  } else if (e.key === 'ArrowDown' && clientesVisibles.length) {
                    e.preventDefault()
                    setClientesSugeridosAbiertos(true)
                    setClienteActivoIndex(index => Math.min(index + 1, clientesVisibles.length - 1))
                  } else if (e.key === 'ArrowUp' && clientesVisibles.length) {
                    e.preventDefault()
                    setClienteActivoIndex(index => Math.max(index - 1, 0))
                  } else if (e.key === 'Enter' && clientesSugeridosAbiertos && clientesVisibles.length) {
                    e.preventDefault()
                    const cliente = clientesVisibles[clienteActivoIndex]
                    setFormulario({ ...formulario, clienteId: cliente.id })
                    setBusquedaCliente('')
                    setClientesSugeridosAbiertos(false)
                  }
                }} />
              {clientesSugeridosAbiertos && busquedaCliente.trim() && (
                <div id="sugerencias-clientes" role="listbox"
                  className="absolute z-20 mt-1 max-h-64 w-full overflow-y-auto rounded-xl border border-white/15 bg-stone-950 p-1 shadow-xl">
                  {clientesVisibles.length ? clientesVisibles.map((cliente, index) => (
                    <button id={`sugerencia-cliente-${index}`} key={cliente.id} type="button"
                      role="option" aria-selected={index === clienteActivoIndex}
                      className={`block w-full rounded-lg px-3 py-2 text-left ${index === clienteActivoIndex ? 'bg-orange-500/20' : 'hover:bg-white/10'}`}
                      onMouseDown={e => e.preventDefault()}
                      onMouseEnter={() => setClienteActivoIndex(index)}
                      onClick={() => {
                        setFormulario({ ...formulario, clienteId: cliente.id })
                        setBusquedaCliente('')
                        setClientesSugeridosAbiertos(false)
                      }}>
                      <span className="block font-medium">{cliente.nombre}</span>
                      <span className="block text-sm text-slate-400">
                        CLI-{cliente.id.toUpperCase()} · {cliente.telefono}{cliente.correo ? ` · ${cliente.correo}` : ''}
                      </span>
                    </button>
                  )) : (
                    <p className="px-3 py-2 text-sm text-slate-400">No se encontraron clientes.</p>
                  )}
                  {clientesCoincidentes.length > 8 && (
                    <p className="px-3 py-2 text-xs text-slate-500">Mostrando los primeros 8 resultados; afina la búsqueda.</p>
                  )}
                </div>
              )}
            </div>
          )}
          {clientes?.length === 0 && <span className="mt-1 block text-sm text-amber-300">Primero registra un cliente.</span>}
        </div>
        <label>Equipo
          <input className="campo" required minLength={2} value={formulario.equipo}
            onChange={e => setFormulario({ ...formulario, equipo: e.target.value })} placeholder="Ej.: amplificador" />
        </label>
        <label>Prioridad
          <select className="campo" value={formulario.prioridad}
            onChange={e => setFormulario({ ...formulario, prioridad: e.target.value })}>
            <option value="normal">Normal</option>
            <option value="alta">Alta</option>
          </select>
        </label>
        <label className="md:col-span-2">Falla reportada
          <textarea className="campo min-h-24" required minLength={2} value={formulario.falla}
            onChange={e => setFormulario({ ...formulario, falla: e.target.value })} />
        </label>
        <label>Fecha estimada (opcional)
          <input className="campo" type="date" value={formulario.fechaEstimada}
            onChange={e => setFormulario({ ...formulario, fechaEstimada: e.target.value })} />
        </label>
        <label>Presupuesto estimado (opcional)
          <input className="campo" type="number" min="0" step="0.01" value={formulario.presupuesto}
            onChange={e => setFormulario({ ...formulario, presupuesto: e.target.value })} />
        </label>
        <div className="md:col-span-2">
          <button className="boton" disabled={ocupado || !clientes?.length}>
            {ocupado ? 'Creando orden…' : 'Crear orden y comprobante'}
          </button>
        </div>
      </form>

      {aviso && <p role="status" className="text-orange-300">{aviso}</p>}

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="panel"><p className="eyebrow">Listas para entrega</p><p className="mt-2 text-2xl font-bold">{cantidadListas}</p></div>
        <div className="panel border-yellow-500/30"><p className="eyebrow text-yellow-300">Repuestos por conseguir</p><p className="mt-2 text-2xl font-bold">{cantidadRepuestos}</p></div>
        <div className="panel border-red-500/30"><p className="eyebrow text-red-300">No reparables</p><p className="mt-2 text-2xl font-bold">{cantidadNoReparables}</p></div>
      </div>

      <div className="panel grid gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="eyebrow">Vista en tiempo real</p>
            <h2 className="mt-1 text-xl font-semibold">Órdenes recibidas</h2>
          </div>
          <span className="badge badge--muted">{ordenesFiltradas.length} resultados</span>
        </div>
        <div className="grid gap-3 md:grid-cols-[minmax(15rem,1fr)_auto]">
          <input className="campo mt-0" type="search" value={busqueda}
            onChange={evento => setBusqueda(evento.target.value)}
            placeholder="Buscar ID de cinta, recibo, cliente, técnico, equipo o falla" aria-label="Buscar órdenes" />
          <div className="flex flex-wrap gap-2" aria-label="Filtrar por estado">
            {([
              ['todas', 'Todas'],
              ['esperando_repuesto', 'Repuesto'],
              ['no_reparable', 'No reparables'],
              ['listo', 'Listas'],
              ['entregado', 'Entregadas'],
            ] as const).map(([estado, texto]) => (
              <button key={estado} type="button" className="boton--filtro"
                aria-pressed={filtroEstado === estado} onClick={() => setFiltroEstado(estado)}>
                {texto}
              </button>
            ))}
          </div>
        </div>
        {ordenes === null ? <p className="text-stone-400">Cargando órdenes…</p> : ordenes.length === 0
          ? <p className="text-stone-400">Aún no hay órdenes de reparación.</p>
          : ordenesFiltradas.length === 0
            ? <p className="text-stone-400">No hay órdenes que coincidan con la búsqueda o el filtro.</p>
            : <div className="table-shell">
              <table className="table-modern">
                <thead><tr>
                  <th>ID cinta</th><th>Número</th><th>Cliente</th><th>Equipo</th><th>Estado</th><th>Técnico</th><th>Fecha</th><th>Acciones</th>
                </tr></thead>
                <tbody>{ordenesFiltradas.map(orden =>
                  <tr key={orden.id} className={orden.estado === 'esperando_repuesto'
                    ? 'fila-repuesto'
                    : orden.estado === 'no_reparable' ? 'fila-no-reparable' : ''}>
                    <td className="font-mono font-bold text-orange-300">{codigoCortoOrden(orden.numero)}</td>
                    <td className="font-semibold">{orden.numero}</td>
                    <td>{orden.clienteNombre}</td>
                    <td>{orden.equipo}</td>
                    <td><span className={`badge ${CLASES_ESTADO[orden.estado]}`}>{ETIQUETAS_ESTADO[orden.estado]}</span></td>
                    <td>
                      {tecnicos === null ? 'Cargando…' : <select className="campo min-w-40" aria-label={`Técnico para ${orden.numero}`}
                        disabled={ordenOcupada === orden.id}
                        value={orden.tecnicoId ?? ''}
                        onChange={evento => asignarTecnico(orden, evento.target.value)}>
                        <option value="">Sin asignar</option>
                        {tecnicos.map(tecnico =>
                          <option key={tecnico.id} value={tecnico.id} disabled={!tecnico.activo && tecnico.id !== orden.tecnicoId}>
                            {tecnico.nombre}{tecnico.activo ? '' : ' (inactivo)'}
                          </option>)}
                      </select>}
                    </td>
                    <td>{fechaTexto(orden.creadoEn)}</td>
                    <td>
                      <div className="grid justify-items-start gap-2">
                        <Link className="text-orange-300 underline" to={`/ordenes/${orden.id}/comprobante`}>Comprobante</Link>
                        {(orden.estado === 'listo' || orden.estado === 'no_reparable') && (
                          <button className="text-left text-sm text-orange-300 underline" disabled={ordenOcupada === orden.id}
                            onClick={() => void marcarEntregada(orden)}>
                            {orden.estado === 'no_reparable' ? 'Registrar devolución' : 'Marcar entregada'}
                          </button>
                        )}
                        {orden.estado === 'entregado' && (
                          <button className="text-left text-sm text-orange-300 underline" disabled={ordenOcupada === orden.id}
                            onClick={() => void reabrirPorGarantia(orden)}>
                            {ordenOcupada === orden.id ? 'Reabriendo…' : 'Reabrir por garantía'}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>)}
                </tbody>
              </table>
            </div>}
      </div>
    </section>
  )
}

async function construirPdf(orden: Orden, urlSeguimiento: string, abonos: Abono[]) {
  const pdf = new jsPDF({ format: 'a5', unit: 'mm' })
  const ancho = pdf.internal.pageSize.getWidth()
  const margen = 14
  const anchoTexto = ancho - margen * 2
  let y = 62

  pdf.setFillColor(20, 20, 20)
  pdf.rect(0, 0, ancho, 52, 'F')
  pdf.setFillColor(249, 115, 22)
  pdf.rect(0, 0, ancho, 3, 'F')
  pdf.setTextColor(255, 255, 255)
  pdf.setFont('helvetica', 'bold')
  pdf.setFontSize(20)
  pdf.text('Técnicos Pereira', ancho / 2, 17, { align: 'center' })
  pdf.setFont('helvetica', 'normal')
  pdf.setFontSize(9)
  pdf.text('COMPROBANTE DE RECEPCIÓN Y PAGOS', ancho / 2, 23, { align: 'center' })
  pdf.setFillColor(249, 115, 22)
  pdf.roundedRect(margen, 29, anchoTexto, 12, 2, 2, 'F')
  pdf.setTextColor(20, 20, 20)
  pdf.setFont('helvetica', 'bold')
  pdf.setFontSize(15)
  pdf.text(orden.numero, ancho / 2, 37, { align: 'center' })
  pdf.setTextColor(80, 80, 80)
  pdf.setFontSize(8)
  pdf.text(`ID PARA LA CINTA: ${codigoCortoOrden(orden.numero)}`, ancho / 2, 47, { align: 'center' })
  pdf.setTextColor(25, 25, 25)
  pdf.setDrawColor(220)
  pdf.line(margen, y, ancho - margen, y)
  y += 6

  const agregarLinea = (titulo: string, valor: string) => {
    const lineas = pdf.splitTextToSize(`${titulo}: ${valor}`, anchoTexto)
    const alto = lineas.length * 5 + 1
    if (y + alto > 190) {
      pdf.addPage()
      y = 18
    }
    pdf.setFont('helvetica', 'normal')
    pdf.setFontSize(10)
    pdf.setTextColor(25, 25, 25)
    pdf.text(lineas, margen, y)
    y += alto
  }

  agregarLinea('Fecha', fechaTexto(orden.creadoEn))
  agregarLinea('Cliente', orden.clienteNombre)
  agregarLinea('ID cliente', `CLI-${orden.clienteId.toUpperCase()}`)
  agregarLinea('Teléfono', orden.clienteTelefono)
  if (orden.clienteCorreo) agregarLinea('Correo', orden.clienteCorreo)
  agregarLinea('Equipo', orden.equipo)
  agregarLinea('Falla reportada', orden.falla)
  agregarLinea('Estado', orden.estado)
  agregarLinea('Presupuesto estimado', orden.presupuesto === null
    ? 'Pendiente'
    : formatoCOP.format(orden.presupuesto))
  const totalAbonado = orden.totalAbonado ?? 0
  const pagadoCompleto = orden.presupuesto !== null && totalAbonado >= orden.presupuesto
  agregarLinea('Estado del pago',
    pagadoCompleto ? 'PAGADO POR COMPLETO' : orden.presupuesto === null ? 'Presupuesto pendiente' : 'Pago parcial')
  agregarLinea('Valor cancelado', formatoCOP.format(totalAbonado))
  const saldo = saldoFinanciero(orden.presupuesto, orden.totalAbonado ?? 0)
  agregarLinea(saldo.etiqueta, saldo.valor)
  if (abonos.length === 0) {
    agregarLinea('Abonos registrados', 'Ninguno')
  } else {
    abonos.forEach(abono => agregarLinea(
      `Abono · ${fechaHoraTexto(abono.creadoEn)}`,
      `${formatoCOP.format(abono.monto)} · ${abono.usuarioNombre}`,
    ))
  }
  if (orden.codigoSeguimiento) {
    agregarLinea('Código privado de seguimiento', orden.codigoSeguimiento)
  }
  if (urlSeguimiento) {
    const qr = await QRCode.toDataURL(urlSeguimiento, {
      errorCorrectionLevel: 'M', margin: 1, width: 240,
      color: { dark: '#111111', light: '#ffffff' },
    })
    if (y + 41 > 192) {
      pdf.addPage()
      y = 18
    }
    pdf.setDrawColor(249, 115, 22)
    pdf.roundedRect(margen, y, anchoTexto, 40, 3, 3, 'S')
    pdf.addImage(qr, 'PNG', margen + 3, y + 3, 34, 34)
    pdf.setFont('helvetica', 'bold')
    pdf.setFontSize(11)
    pdf.setTextColor(25, 25, 25)
    pdf.text('Consulta el estado', margen + 42, y + 11)
    pdf.setFont('helvetica', 'normal')
    pdf.setFontSize(8)
    pdf.text(pdf.splitTextToSize('Escanea el código QR con tu celular para revisar el avance de la reparación.', anchoTexto - 46),
      margen + 42, y + 17)
  }
  return pdf
}

export function Comprobante() {
  const { id } = useParams()
  const [orden, setOrden] = useState<Orden | null>(null)
  const [abonos, setAbonos] = useState<Abono[] | null>(null)
  const [cargando, setCargando] = useState(true)
  const [aviso, setAviso] = useState('')
  const [creandoSeguimiento, setCreandoSeguimiento] = useState(false)
  const [codigoQr, setCodigoQr] = useState('')

  useEffect(() => {
    if (!id) {
      setAviso('No se indicó una orden.')
      setCargando(false)
      return
    }
    return onSnapshot(doc(db, 'repairOrders', id),
      snapshot => {
        setOrden(snapshot.exists() ? { id: snapshot.id, ...snapshot.data() } as Orden : null)
        setCargando(false)
      },
      error => {
        console.error('No se pudo cargar el comprobante.', error)
        setAviso('No se pudo cargar el comprobante. Verifica las reglas de Firestore y tu conexión.')
        setCargando(false)
      })
  }, [id])

  useEffect(() => {
    if (!id) {
      setAbonos([])
      return
    }
    return onSnapshot(
      query(collection(db, 'repairOrders', id, 'payments'), orderBy('creadoEn', 'desc')),
      snapshot => {
        setAbonos(snapshot.docs.map(documento => ({
          id: documento.id,
          ...documento.data({ serverTimestamps: 'estimate' }),
        } as Abono)))
      },
      error => {
        console.error(`No se pudieron cargar los abonos del comprobante ${id}.`, error)
        setAbonos([])
        setAviso('No se pudo cargar el historial de abonos. Verifica las reglas de Firestore.')
      },
    )
  }, [id])

  useEffect(() => {
    if (!orden) return
    const tituloAnterior = document.title
    document.title = nombreArchivoSeguro(orden.equipo)
    return () => { document.title = tituloAnterior }
  }, [orden?.equipo])

  const urlQr = orden?.codigoSeguimiento
    ? `${window.location.origin}${import.meta.env.BASE_URL}consulta?codigo=${orden.codigoSeguimiento}`
    : ''

  useEffect(() => {
    if (!urlQr) {
      setCodigoQr('')
      return
    }
    let cancelado = false
    QRCode.toDataURL(urlQr, {
      errorCorrectionLevel: 'M', margin: 1, width: 240,
      color: { dark: '#111111', light: '#ffffff' },
    }).then(imagen => {
      if (!cancelado) setCodigoQr(imagen)
    }).catch(error => {
      console.error('No se pudo generar el código QR del comprobante.', error)
      if (!cancelado) {
        setCodigoQr('error')
        setAviso('No se pudo generar el código QR. El enlace de consulta sigue disponible.')
      }
    })
    return () => { cancelado = true }
  }, [urlQr])

  async function activarSeguimiento() {
    if (!id || !orden) return
    setCreandoSeguimiento(true)
    setAviso('')
    const codigo = nuevoCodigoSeguimiento()
    const ordenRef = doc(db, 'repairOrders', id)
    const estadoPublicoRef = doc(db, 'publicOrderStatus', codigo)
    try {
      const codigoFinal = await runTransaction(db, async transaction => {
        const snapshot = await transaction.get(ordenRef)
        if (!snapshot.exists()) throw new Error('No se encontró la orden.')
        const actual = snapshot.data()
        if (actual.codigoSeguimiento) return actual.codigoSeguimiento as string
        const ahora = serverTimestamp()
        transaction.update(ordenRef, { codigoSeguimiento: codigo, actualizadoEn: ahora })
        transaction.set(estadoPublicoRef, {
          orderId: id,
          numero: actual.numero,
          equipo: actual.equipo,
          estado: actual.estado,
          fechaEstimada: actual.fechaEstimada ?? null,
          actualizadoEn: ahora,
        })
        return codigo
      })
      setAviso(`Seguimiento activado. Código: ${codigoFinal}`)
    } catch (error) {
      console.error('No se pudo activar el seguimiento público.', error)
      setAviso('No se pudo activar el seguimiento. Verifica las reglas de Firestore y tu conexión.')
    } finally {
      setCreandoSeguimiento(false)
    }
  }

  function urlSeguimiento() {
    if (!orden?.codigoSeguimiento) return ''
    return `${window.location.origin}${import.meta.env.BASE_URL}consulta?codigo=${orden.codigoSeguimiento}`
  }

  async function descargarPdf() {
    if (!orden) return
    try {
      const pdf = await construirPdf(orden, urlSeguimiento(), abonos ?? [])
      pdf.save(`${nombreArchivoSeguro(orden.equipo)}.pdf`)
    } catch (error) {
      console.error('No se pudo generar el PDF del comprobante.', error)
      setAviso('No se pudo generar el PDF. Verifica e inténtalo de nuevo.')
    }
  }

  async function enviarPorWhatsApp() {
    if (!orden) return
    if (!orden.codigoSeguimiento) {
      setAviso('Activa primero el código de seguimiento para compartir el recibo.')
      return
    }
    const link = urlSeguimiento()
    const totalAbonado = orden.totalAbonado ?? 0
    const pagadoCompleto = orden.presupuesto !== null && totalAbonado >= orden.presupuesto
    const textoPago = pagadoCompleto
      ? `Pago cancelado por completo: ${formatoCOP.format(totalAbonado)}.`
      : `Valor cancelado hasta ahora: ${formatoCOP.format(totalAbonado)}.`
    const mensaje = `Hola, te comparto el comprobante ${orden.numero} para tu equipo ${orden.equipo}. ${textoPago} Consulta el estado aquí: ${link}`
    let pdf: jsPDF
    try {
      pdf = await construirPdf(orden, link, abonos ?? [])
    } catch (error) {
      console.error('No se pudo generar el PDF para WhatsApp.', error)
      setAviso('No se pudo preparar el comprobante para WhatsApp. Verifica e inténtalo de nuevo.')
      return
    }
    const archivo = new File([pdf.output('blob')], `${nombreArchivoSeguro(orden.equipo)}.pdf`, { type: 'application/pdf' })
    const wa = numeroWhatsApp(orden.clienteTelefono)
    const urlWhatsApp = `https://wa.me/${wa}?text=${encodeURIComponent(mensaje)}`

    if (navigator.canShare?.({ files: [archivo] }) && navigator.share) {
      try {
        await navigator.share({ files: [archivo], title: orden.numero, text: mensaje })
        return
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return
        console.error('No se pudo compartir el PDF desde el navegador.', error)
        window.location.assign(urlWhatsApp)
        return
      }
    }
    window.open(urlWhatsApp, '_blank', 'noopener,noreferrer')
  }

  if (cargando) return <p>Cargando comprobante…</p>
  if (!orden) return <section className="grid gap-4"><p role="alert">{aviso || 'No se encontró la orden.'}</p><Link className="enlace" to="/ordenes">Volver a órdenes</Link></section>
  if (abonos === null) return <p>Cargando comprobante…</p>

  const saldo = saldoFinanciero(orden.presupuesto, orden.totalAbonado ?? 0)
  const totalAbonado = orden.totalAbonado ?? 0
  const pagadoCompleto = orden.presupuesto !== null && totalAbonado >= orden.presupuesto
  return (
    <section className="mx-auto grid max-w-2xl gap-4">
      <div className="no-print flex flex-wrap gap-3">
        <Link className="boton" to="/ordenes">Volver a órdenes</Link>
        <button className="boton" onClick={() => window.print()}>Imprimir</button>
        <button className="boton-secundario" onClick={descargarPdf}>Descargar PDF</button>
        <button className="rounded border border-emerald-700 px-4 py-2 text-emerald-300"
          disabled={!orden.codigoSeguimiento} onClick={enviarPorWhatsApp}>
          Enviar por WhatsApp
        </button>
      </div>
      {!orden.codigoSeguimiento
        ? <div className="no-print panel grid gap-2">
          <p>Esta orden es anterior al seguimiento en línea. Actívalo para que el cliente pueda consultar su estado sin crear una cuenta.</p>
          <button className="boton justify-self-start" disabled={creandoSeguimiento} onClick={activarSeguimiento}>
            {creandoSeguimiento ? 'Activando…' : 'Activar seguimiento del cliente'}
          </button>
        </div>
        : <div className="no-print panel grid gap-2">
          <p><strong>Código privado de seguimiento:</strong> <span className="font-mono break-all">{orden.codigoSeguimiento}</span></p>
          <a className="text-orange-300 underline" href={urlSeguimiento()} target="_blank" rel="noreferrer">Abrir consulta pública</a>
        </div>}
      {aviso && <p role="status" className="no-print text-orange-300">{aviso}</p>}
      <article id="comprobante" className="overflow-hidden rounded-2xl border border-orange-500/30 bg-stone-950 shadow-2xl">
        <header className="bg-gradient-to-br from-orange-500 to-amber-400 px-6 py-7 text-stone-950">
          <p className="text-xs font-black uppercase tracking-[.2em]">Técnicos Pereira · Servicio técnico</p>
          <h1 className="mt-2 text-3xl font-black">Comprobante</h1>
          <p className="mt-1 font-medium">Recepción y seguimiento de equipo</p>
          <div className="mt-5 flex flex-wrap items-end justify-between gap-3 border-t border-black/20 pt-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider">Orden</p>
              <p className="text-2xl font-black">{orden.numero}</p>
            </div>
            <p className="rounded-lg border border-black/20 bg-black/10 px-3 py-2 font-mono text-sm font-bold">
              ID CINTA · {codigoCortoOrden(orden.numero)}
            </p>
          </div>
        </header>
        <div className="grid gap-5 p-5 sm:p-6">
          <div className="grid gap-3 sm:grid-cols-2">
            <p><strong>Fecha de recepción</strong><br />{fechaTexto(orden.creadoEn)}</p>
            <p><strong>Estado de reparación</strong><br /><span className={`badge mt-2 ${CLASES_ESTADO[orden.estado]}`}>{ETIQUETAS_ESTADO[orden.estado]}</span></p>
            <p><strong>Cliente</strong><br />{orden.clienteNombre}</p>
            <p><strong>ID de cliente</strong><br />CLI-{orden.clienteId.toUpperCase()}</p>
            <p><strong>Teléfono</strong><br />{orden.clienteTelefono}</p>
            {orden.clienteCorreo && <p><strong>Correo</strong><br />{orden.clienteCorreo}</p>}
            <p><strong>Equipo</strong><br />{orden.equipo}</p>
            <p className="sm:col-span-2"><strong>Falla reportada</strong><br />{orden.falla}</p>
          </div>
          <section className="grid gap-3 rounded-xl border border-white/10 bg-white/[.04] p-4 sm:grid-cols-3">
            <div>
              <p className="eyebrow">Presupuesto</p>
              <p className="mt-1 font-semibold">{orden.presupuesto === null ? 'Pendiente' : formatoCOP.format(orden.presupuesto)}</p>
            </div>
            <div>
              <p className="eyebrow">Valor cancelado</p>
              <p className="mt-1 text-xl font-bold text-emerald-300">{formatoCOP.format(totalAbonado)}</p>
            </div>
            <div>
              <p className="eyebrow">{pagadoCompleto ? 'Estado del pago' : saldo.etiqueta}</p>
              <p className={`mt-1 font-bold ${pagadoCompleto ? 'text-emerald-300' : ''}`}>
                {pagadoCompleto ? 'PAGADO POR COMPLETO' : saldo.valor}
              </p>
            </div>
          </section>
          {orden.codigoSeguimiento && (
            <section className="flex flex-wrap items-center gap-4 rounded-xl border border-orange-400/30 bg-orange-400/5 p-4">
              {codigoQr && codigoQr !== 'error'
                ? <img src={codigoQr} alt="Código QR para consultar el estado de la orden" className="h-28 w-28 rounded-lg bg-white p-1" />
                : <div className="grid h-28 w-28 place-items-center rounded-lg bg-white px-2 text-center text-xs text-stone-700">
                  {codigoQr === 'error' ? 'QR no disponible' : 'Generando QR…'}
                </div>}
              <div className="min-w-0 flex-1">
                <h2 className="font-bold">Consulta el estado de tu equipo</h2>
                <p className="mt-1 text-sm text-slate-300">Escanea el código QR con la cámara de tu celular.</p>
                <a className="mt-2 block break-all text-sm text-orange-300 underline" href={urlSeguimiento()} target="_blank" rel="noreferrer">
                  Abrir consulta en línea
                </a>
                <p className="mt-2 break-all font-mono text-xs text-slate-500">Código: {orden.codigoSeguimiento}</p>
              </div>
            </section>
          )}
          <section className="grid gap-2 border-t border-slate-700 pt-4">
            <h2 className="font-semibold">Abonos registrados</h2>
            {abonos.length === 0
              ? <p className="text-sm text-slate-400">No se han registrado abonos.</p>
              : <ol className="grid gap-2 text-sm">
                {abonos.map(abono =>
                  <li key={abono.id} className="flex flex-wrap justify-between gap-2">
                    <span>{formatoCOP.format(abono.monto)} · {abono.usuarioNombre}</span>
                    <time className="text-slate-400">{fechaHoraTexto(abono.creadoEn)}</time>
                  </li>)}
              </ol>}
          </section>
          <footer className="border-t border-slate-700 pt-4 text-sm text-slate-400">
            Conserve este comprobante. El número de orden y el ID de cinta se mantienen si el equipo regresa por garantía.
          </footer>
        </div>
      </article>
    </section>
  )
}
