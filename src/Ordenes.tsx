import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { FirebaseError } from 'firebase/app'
import {
  collection, doc, onSnapshot, orderBy, query, runTransaction, serverTimestamp, Timestamp, updateDoc, where,
} from 'firebase/firestore'
import { jsPDF } from 'jspdf'
import QRCode from 'qrcode'
import { db } from './firebase'
import { useSesion } from './auth'
import {
  codigoCortoOrden, formatearCOP, formatearTelefono, nombreArchivoSeguro, nuevoCodigoSeguimiento, numeroWhatsApp,
  tokensBusqueda,
} from './formatos'
import { CLASES_ESTADO, ETIQUETAS_ESTADO, type EstadoOrden } from './estados'
import { eliminarOrden as eliminarOrdenCompleta } from './eliminaciones'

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
  equipos?: EquipoOrden[]
  tecnicoId: string | null
  tecnicoNombre: string | null
  equipoRecibidoPorId?: string | null
  equipoRecibidoPorNombre?: string | null
  equipoRecibidoEn?: Timestamp | null
  entregadoEn?: Timestamp | null
  estado: EstadoOrden
  prioridad: string
  fechaEstimada: Timestamp | Date | null
  presupuesto: number | null
  totalAbonado?: number
  garantiaActiva?: boolean
  creadoEn: Timestamp | Date
}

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

interface EquipoFormulario {
  equipo: string
  falla: string
  cantidad: string
  detalles: string
}

interface FormularioOrden {
  clienteId: string
  equipos: EquipoFormulario[]
  prioridad: string
  fechaEstimada: string
  presupuesto: string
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

const formularioInicial: FormularioOrden = {
  clienteId: '',
  equipos: [{ equipo: '', falla: '', cantidad: '1', detalles: '' }],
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
    valor: formatearCOP(Math.abs(saldo)),
  }
}

function normalizar(texto: string) {
  return texto.toLocaleLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim()
}

function equiposDeOrden(orden: Orden): EquipoOrdenCompleto[] {
  return orden.equipos?.length
    ? orden.equipos.map(equipo => ({ ...equipo, cantidad: equipo.cantidad ?? 1, detalles: equipo.detalles ?? '' }))
    : [{ equipo: orden.equipo, falla: orden.falla, cantidad: 1, detalles: '' }]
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
  const [filtroEstado, setFiltroEstado] = useState<'todas' | 'esperando_repuesto' | 'no_reparable' | 'listo'>('todas')

  function actualizarEquipo(indice: number, campo: keyof EquipoFormulario, valor: string) {
    setFormulario(actual => ({
      ...actual,
      equipos: actual.equipos.map((equipo, i) => i === indice ? { ...equipo, [campo]: valor } : equipo),
    }))
  }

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
    const equipos: EquipoOrdenCompleto[] = formulario.equipos.map(({ equipo, falla, cantidad, detalles }) => ({
      equipo: equipo.trim(),
      falla: falla.trim(),
      cantidad: Number(cantidad),
      detalles: detalles.trim(),
    }))
    if (equipos.length === 0 || equipos.some(equipo =>
      equipo.equipo.length < 2
      || equipo.falla.length < 2
      || !Number.isSafeInteger(equipo.cantidad)
      || equipo.cantidad < 1
      || equipo.detalles.length > 500
    )) {
      setAviso('Cada renglón debe tener equipo, falla y una cantidad entera mayor que cero. Los detalles admiten hasta 500 caracteres.')
      return
    }
    const equipoResumen = equipos.map(equipo => `${equipo.cantidad} × ${equipo.equipo}`).join(' · ')
    const fallaResumen = equipos.map((equipo, indice) =>
      `${indice + 1}. ${equipo.cantidad} × ${equipo.equipo}: ${equipo.falla}${equipo.detalles ? ` (Recepción: ${equipo.detalles})` : ''}`,
    ).join(' | ')
    const presupuesto = formulario.presupuesto.trim() ? Number(formulario.presupuesto) : null
    if (presupuesto !== null && (!Number.isSafeInteger(presupuesto) || presupuesto < 0)) {
      setAviso('El presupuesto debe ser un valor entero de pesos, igual o mayor que cero.')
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
          equipos,
          equipo: equipoResumen,
          falla: fallaResumen,
          tecnicoId: null,
          tecnicoNombre: null,
          estado: 'recibido',
          prioridad: formulario.prioridad,
          fechaEstimada,
          presupuesto,
          totalAbonado: 0,
          ultimoAbonoId: null,
          searchTokens: tokensBusqueda(`${numero} ${cliente.nombre} ${cliente.telefono} ${fallaResumen}`),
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
          equipo: equipoResumen,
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
      const fueGarantia = await runTransaction(db, async transaction => {
        const snapshot = await transaction.get(ordenRef)
        if (!snapshot.exists() || !['listo', 'no_reparable'].includes(snapshot.data().estado)) {
          throw new Error('La orden debe estar lista o marcada como no reparable para registrar su devolución.')
        }
        const actual = snapshot.data()
        const presupuestoActual = typeof actual.presupuesto === 'number' ? actual.presupuesto : null
        const totalAbonado = typeof actual.totalAbonado === 'number' ? actual.totalAbonado : 0
        const entregaGarantia = actual.garantiaActiva === true
        if (!entregaGarantia) {
          if (presupuestoActual === null || !Number.isFinite(presupuestoActual)) {
            throw new Error('Antes de entregar, registra el presupuesto total de la orden.')
          }
          if (!Number.isFinite(totalAbonado) || totalAbonado < presupuestoActual) {
            const faltante = Math.max(0, presupuestoActual - totalAbonado)
            throw new Error(`No se puede entregar: falta pagar ${formatearCOP(faltante)}.`)
          }
        }
        const estadoAnterior = actual.estado as EstadoOrden
        const ahora = serverTimestamp()
        const codigoSeguimiento = actual.codigoSeguimiento as string | undefined
        transaction.update(ordenRef, {
          estado: 'entregado',
          entregadoEn: ahora,
          actualizadoEn: ahora,
          ultimaHistoriaId: historialRef.id,
          garantiaActiva: false,
        })
        transaction.set(historialRef, {
          estadoAnterior,
          estadoNuevo: 'entregado',
          usuarioId: user.uid,
          usuarioNombre: perfil.nombre,
          comentario: entregaGarantia
            ? 'Entrega de garantía registrada. Se conserva el pago original; no se genera un cobro duplicado.'
            : 'Entrega registrada en recepción.',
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
        return entregaGarantia
      })
      setAviso(fueGarantia
        ? `La garantía de ${orden.numero} quedó entregada sin volver a cobrar el pago original.`
        : `La orden ${orden.numero} quedó marcada como entregada.`)
    } catch (error) {
      console.error('No se pudo registrar la entrega.', error)
      if (error instanceof Error && (
        error.message.startsWith('La orden debe')
        || error.message.startsWith('Antes de entregar')
        || error.message.startsWith('No se puede entregar')
      )) {
        setAviso(error.message)
      } else if (error instanceof FirebaseError && error.code === 'permission-denied') {
        setAviso('Firestore rechazó la entrega. Verifica que la orden esté lista, que el pago cubra el presupuesto o que la marca de garantía esté activa, y que hayas publicado las reglas actuales.')
      } else if (error instanceof FirebaseError) {
        setAviso(`No se pudo completar la entrega (Firebase: ${error.code}). Comprueba la conexión e inténtalo de nuevo.`)
      } else {
        setAviso('No se pudo registrar la entrega. Verifica las reglas de Firestore y tu conexión.')
      }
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
          entregadoEn: null,
          actualizadoEn: ahora,
          ultimaHistoriaId: historialRef.id,
          garantiaActiva: true,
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

  async function borrarOrden(orden: Orden) {
    if (!window.confirm(
      `¿Estás seguro de eliminar la orden ${orden.numero}? Se borrarán también su historial, pagos, custodia, alertas, seguimiento público y notas técnicas. Esta acción no se puede deshacer.`,
    )) return
    setOrdenOcupada(orden.id)
    setAviso('')
    try {
      await eliminarOrdenCompleta(orden)
      setAviso(`La orden ${orden.numero} y sus datos asociados fueron eliminados.`)
    } catch (error) {
      console.error(`No se pudo eliminar la orden ${orden.id}.`, error)
      setAviso(error instanceof Error ? error.message : 'No se pudo eliminar la orden. Revisa los permisos de Firestore y vuelve a intentar.')
    } finally {
      setOrdenOcupada('')
    }
  }

  const ordenesActivas = useMemo(() => (ordenes ?? []).filter(orden => orden.estado !== 'entregado'), [ordenes])
  const ordenesFiltradas = useMemo(() => ordenesActivas.filter(orden => {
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
  }), [ordenesActivas, busqueda, filtroEstado])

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
        <h1 className="mt-2 text-3xl font-bold">Órdenes activas</h1>
        <p className="mt-1 text-sm text-stone-400">Las órdenes entregadas están organizadas por día, semana o mes en el archivo.</p>
      </div>

      <form onSubmit={crearOrden} className="panel grid gap-3 md:grid-cols-2">
        <div className="md:col-span-2">
          <label htmlFor="buscar-cliente">Cliente</label>
          {clienteSeleccionado ? (
            <div className="mt-1 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-orange-400/40 bg-orange-400/10 p-3">
              <div>
                <p className="font-medium">{clienteSeleccionado.nombre}</p>
                <p className="text-sm text-slate-400">
                  CLI-{clienteSeleccionado.id.toUpperCase()} · {formatearTelefono(clienteSeleccionado.telefono)}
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
                        CLI-{cliente.id.toUpperCase()} · {formatearTelefono(cliente.telefono)}{cliente.correo ? ` · ${cliente.correo}` : ''}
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
        <div className="md:col-span-2 grid gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">Equipos de esta orden</h2>
            <button type="button" className="boton-secundario"
              onClick={() => setFormulario(actual => ({
                ...actual,
                equipos: [...actual.equipos, { equipo: '', falla: '', cantidad: '1', detalles: '' }],
              }))}>
              Agregar equipo
            </button>
          </div>
          {formulario.equipos.map((equipo, indice) => (
            <fieldset key={indice} className="grid gap-3 rounded-xl border border-slate-700 p-3 sm:grid-cols-2">
              <div className="flex items-center justify-between gap-3 sm:col-span-2">
                <legend className="font-medium">Equipo {indice + 1}</legend>
                {formulario.equipos.length > 1 && <button type="button" className="text-sm text-red-300 underline"
                  aria-label={`Quitar equipo ${indice + 1}`}
                  onClick={() => setFormulario(actual => ({
                    ...actual,
                    equipos: actual.equipos.filter((_, i) => i !== indice),
                  }))}>
                  Quitar
                </button>}
              </div>
              <label>Nombre del equipo
                <input className="campo" required minLength={2} value={equipo.equipo}
                  onChange={e => actualizarEquipo(indice, 'equipo', e.target.value)} placeholder="Ej.: amplificador" />
              </label>
              <label>Cantidad recibida
                <input className="campo" type="number" min="1" step="1" required value={equipo.cantidad}
                  onChange={e => actualizarEquipo(indice, 'cantidad', e.target.value)} />
              </label>
              <label className="sm:col-span-2">Detalles al recibir (color, tapas o tornillos faltantes, etc.)
                <textarea className="campo min-h-16" maxLength={500} value={equipo.detalles}
                  onChange={e => actualizarEquipo(indice, 'detalles', e.target.value)}
                  placeholder="Opcional: describe el estado y los accesorios recibidos." />
              </label>
              <label className="sm:col-span-2">Falla reportada
                <textarea className="campo min-h-20" required minLength={2} value={equipo.falla}
                  onChange={e => actualizarEquipo(indice, 'falla', e.target.value)} />
              </label>
            </fieldset>
          ))}
        </div>
        <label>Prioridad
          <select className="campo" value={formulario.prioridad}
            onChange={e => setFormulario({ ...formulario, prioridad: e.target.value })}>
            <option value="normal">Normal</option>
            <option value="alta">Alta</option>
          </select>
        </label>
        <label>Fecha estimada (opcional)
          <input className="campo" type="date" value={formulario.fechaEstimada}
            onChange={e => setFormulario({ ...formulario, fechaEstimada: e.target.value })} />
        </label>
        <label>Presupuesto estimado (opcional)
          <input className="campo" type="number" min="0" step="1" value={formulario.presupuesto}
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
            ] as const).map(([estado, texto]) => (
              <button key={estado} type="button" className="boton--filtro"
                aria-pressed={filtroEstado === estado} onClick={() => setFiltroEstado(estado)}>
                {texto}
              </button>
            ))}
          </div>
        </div>
        {ordenes === null ? <p className="text-stone-400">Cargando órdenes…</p> : ordenesActivas.length === 0
          ? <p className="text-stone-400">No hay órdenes activas. Consulta el archivo para ver las entregadas.</p>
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
                            <td className="space-y-1">
                              <span className={`badge ${CLASES_ESTADO[orden.estado]}`}>{ETIQUETAS_ESTADO[orden.estado]}</span>
                              {orden.garantiaActiva && <span className="badge badge--yellow block w-fit">Garantía en curso</span>}
                            </td>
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
                        {perfil?.rol === 'admin' && <Link className="text-orange-300 underline" to={`/ordenes/${orden.id}/editar`}>Corregir datos</Link>}
                        {(orden.estado === 'listo' || orden.estado === 'no_reparable') && (
                          <button className="text-left text-sm text-orange-300 underline" disabled={ordenOcupada === orden.id}
                            onClick={() => void marcarEntregada(orden)}>
                            {orden.garantiaActiva
                              ? 'Entregar garantía'
                              : orden.estado === 'no_reparable' ? 'Registrar devolución' : 'Marcar entregada'}
                          </button>
                        )}
                        {orden.estado === 'entregado' && (
                          <button className="text-left text-sm text-orange-300 underline" disabled={ordenOcupada === orden.id}
                            onClick={() => void reabrirPorGarantia(orden)}>
                            {ordenOcupada === orden.id ? 'Reabriendo…' : 'Reabrir por garantía'}
                          </button>
                        )}
                        {perfil?.rol === 'admin' && (
                          <button className="text-left text-sm text-red-300 underline"
                            disabled={ordenOcupada === orden.id}
                            onClick={() => void borrarOrden(orden)}>
                            {ordenOcupada === orden.id ? 'Procesando…' : 'Eliminar orden'}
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

async function construirPdf(orden: Orden, urlSeguimiento: string) {
  const equipos = equiposDeOrden(orden)
  const medidor = new jsPDF({ format: [105, 155], unit: 'mm' })
  const detallesEquipos = equipos.map((equipo, indice) => {
    medidor.setFont('helvetica', 'bold')
    medidor.setFontSize(7)
    const nombre = medidor.splitTextToSize(`${indice + 1}. ${equipo.cantidad} × ${equipo.equipo}`, 89)
    medidor.setFont('helvetica', 'normal')
    medidor.setFontSize(6)
    const falla = medidor.splitTextToSize(`Falla: ${equipo.falla}`, 86)
    const recepcion = equipo.detalles ? medidor.splitTextToSize(`Recepción: ${equipo.detalles}`, 86) : []
    return { nombre, falla, recepcion }
  })
  const altoDetalles = detallesEquipos.reduce(
    (alto, detalle) => alto + detalle.nombre.length * 3.2 + detalle.falla.length * 2.7 + detalle.recepcion.length * 2.7 + 2,
    0,
  )
  const yPago = Math.max(102, 90 + altoDetalles + 2)
  const altoPagina = Math.max(155, yPago + 43)
  const pdf = new jsPDF({ format: [105, altoPagina], unit: 'mm' })
  const ancho = pdf.internal.pageSize.getWidth()
  const alto = pdf.internal.pageSize.getHeight()
  const margen = 8
  const anchoTexto = ancho - margen * 2
  const totalAbonado = orden.totalAbonado ?? 0
  const presupuesto = orden.presupuesto === null ? 'Pendiente' : formatearCOP(orden.presupuesto)
  const estadoPago = orden.presupuesto === null
    ? 'Presupuesto pendiente'
    : totalAbonado >= orden.presupuesto ? 'PAGADO POR COMPLETO' : 'Pago parcial'

  pdf.setFillColor(250, 248, 244)
  pdf.rect(0, 0, ancho, alto, 'F')
  pdf.setFillColor(22, 32, 48)
  pdf.rect(0, 0, ancho, 28, 'F')
  pdf.setFillColor(249, 115, 22)
  pdf.rect(0, 0, ancho, 3, 'F')
  pdf.setFillColor(20, 184, 166)
  pdf.rect(ancho - 4, 3, 4, 25, 'F')

  pdf.setFillColor(249, 115, 22)
  pdf.roundedRect(8, 7, 15, 15, 3, 3, 'F')
  pdf.setTextColor(28, 31, 37)
  pdf.setFont('helvetica', 'bold')
  pdf.setFontSize(10)
  pdf.text('TP', 15.5, 16.5, { align: 'center' })
  pdf.setTextColor(255, 255, 255)
  pdf.setFontSize(12)
  pdf.text('Técnicos Pereira', 28, 13)
  pdf.setFont('helvetica', 'normal')
  pdf.setFontSize(7)
  pdf.setTextColor(205, 215, 225)
  pdf.text('RECIBO DE SERVICIO TÉCNICO', 28, 19)

  pdf.setTextColor(255, 234, 215)
  pdf.setFont('helvetica', 'bold')
  pdf.setFontSize(43)
  pdf.text('TP', ancho - 12, 91, { align: 'right', angle: -12 })

  pdf.setFillColor(255, 229, 204)
  pdf.roundedRect(margen, 32, anchoTexto, 19, 3, 3, 'F')
  pdf.setTextColor(38, 42, 48)
  pdf.setFont('helvetica', 'bold')
  pdf.setFontSize(12)
  pdf.text(orden.numero, margen + 4, 40)
  pdf.setFont('helvetica', 'normal')
  pdf.setFontSize(7)
  pdf.text(`ID DE CINTA  ${codigoCortoOrden(orden.numero)}`, margen + 4, 46)
  pdf.setFillColor(22, 32, 48)
  pdf.roundedRect(ancho - 38, 36, 27, 10, 4, 4, 'F')
  pdf.setTextColor(255, 255, 255)
  pdf.setFont('helvetica', 'bold')
  pdf.setFontSize(6)
  pdf.text(ETIQUETAS_ESTADO[orden.estado].toLocaleUpperCase(), ancho - 24.5, 42, { align: 'center' })

  const agregarCampo = (
    titulo: string, valor: string, x: number, y: number, anchoCampo: number, maxLineas = 1, tamanoFuente = 8,
  ) => {
    pdf.setFont('helvetica', 'bold')
    pdf.setFontSize(6)
    pdf.setTextColor(104, 112, 122)
    pdf.text(titulo.toLocaleUpperCase(), x, y)
    pdf.setFont('helvetica', 'normal')
    pdf.setFontSize(tamanoFuente)
    pdf.setTextColor(32, 38, 46)
    const todasLasLineas = pdf.splitTextToSize(valor || '—', anchoCampo)
    const lineas = todasLasLineas.slice(0, maxLineas)
    if (todasLasLineas.length > maxLineas && lineas.length) {
      const ultima = lineas.length - 1
      lineas[ultima] = `${lineas[ultima].slice(0, Math.max(1, lineas[ultima].length - 3))}...`
    }
    pdf.text(lineas, x, y + 4)
  }

  pdf.setDrawColor(225, 219, 211)
  pdf.line(margen, 55, ancho - margen, 55)
  agregarCampo('Cliente', orden.clienteNombre, margen, 60, 53, 2)
  agregarCampo('Recibido', fechaTexto(orden.creadoEn), ancho - 41, 60, 33)
  agregarCampo('Teléfono', formatearTelefono(orden.clienteTelefono), margen, 74, anchoTexto)
  pdf.setFont('helvetica', 'bold')
  pdf.setFontSize(6)
  pdf.setTextColor(104, 112, 122)
  pdf.text(equipos.length === 1 ? 'EQUIPO' : 'EQUIPOS', margen, 86)
  let yEquipo = 90
  detallesEquipos.forEach((detalle, indice) => {
    pdf.setFont('helvetica', 'bold')
    pdf.setFontSize(7)
    pdf.setTextColor(32, 38, 46)
    pdf.text(detalle.nombre, margen, yEquipo)
    yEquipo += detalle.nombre.length * 3.2
    pdf.setFont('helvetica', 'normal')
    pdf.setFontSize(6)
    pdf.setTextColor(104, 112, 122)
    pdf.text(detalle.falla, margen + 3, yEquipo)
    yEquipo += detalle.falla.length * 2.7
    if (detalle.recepcion.length) {
      pdf.text(detalle.recepcion, margen + 3, yEquipo + 2)
      yEquipo += detalle.recepcion.length * 2.7 + 2
    } else {
      yEquipo += 2
    }
  })

  pdf.setFillColor(255, 255, 255)
  pdf.roundedRect(margen, yPago, 61, 25, 3, 3, 'F')
  pdf.setDrawColor(234, 218, 198)
  pdf.roundedRect(margen, yPago, 61, 25, 3, 3, 'S')
  agregarCampo('Presupuesto', presupuesto, margen + 3, yPago + 6, 27, 1, 6)
  agregarCampo('Abonado', formatearCOP(totalAbonado), margen + 32, yPago + 6, 26, 1, 6)
  pdf.setFont('helvetica', 'bold')
  pdf.setFontSize(6)
  pdf.setTextColor(22, 139, 119)
  pdf.text(estadoPago, margen + 3, yPago + 21)

  if (urlSeguimiento) {
    const qr = await QRCode.toDataURL(urlSeguimiento, {
      errorCorrectionLevel: 'M', margin: 1, width: 200,
      color: { dark: '#111111', light: '#ffffff' },
    })
    pdf.setFillColor(255, 255, 255)
    pdf.roundedRect(ancho - 37, yPago - 4, 29, 29, 3, 3, 'F')
    pdf.setDrawColor(20, 184, 166)
    pdf.roundedRect(ancho - 37, yPago - 4, 29, 29, 3, 3, 'S')
    pdf.addImage(qr, 'PNG', ancho - 34, yPago - 1, 23, 23)
    pdf.setFont('helvetica', 'bold')
    pdf.setFontSize(5.5)
    pdf.setTextColor(22, 32, 48)
    pdf.text('ESCANEA PARA VER ESTADO', ancho - 22.5, yPago + 29, { align: 'center' })
    pdf.setFont('helvetica', 'normal')
    pdf.setFontSize(4.5)
    pdf.text(pdf.splitTextToSize(orden.codigoSeguimiento ?? '', 28), ancho - 22.5, yPago + 33, {
      align: 'center', lineHeightFactor: 0.9,
    })
  } else {
    pdf.setFont('helvetica', 'normal')
    pdf.setFontSize(6)
    pdf.setTextColor(104, 112, 122)
    pdf.text('Seguimiento no activado', ancho - 37, yPago + 8, { maxWidth: 29, align: 'center' })
  }
  pdf.setDrawColor(225, 219, 211)
  pdf.line(margen, alto - 3, ancho - margen, alto - 3)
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
      const pdf = await construirPdf(orden, urlSeguimiento())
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
      ? `Pago cancelado por completo: ${formatearCOP(totalAbonado)}.`
      : `Valor cancelado hasta ahora: ${formatearCOP(totalAbonado)}.`
    const mensaje = `Hola, te comparto el comprobante ${orden.numero} para tus equipos ${orden.equipo}. ${textoPago} Consulta el estado aquí: ${link}`
    let pdf: jsPDF
    try {
      pdf = await construirPdf(orden, link)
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
            <p><strong>Teléfono</strong><br />{formatearTelefono(orden.clienteTelefono)}</p>
            {orden.clienteCorreo && <p><strong>Correo</strong><br />{orden.clienteCorreo}</p>}
            <section className="sm:col-span-2">
              <p><strong>{equiposDeOrden(orden).length === 1 ? 'Equipo' : 'Equipos'}</strong></p>
              <ul className="mt-1 grid gap-2">
                {equiposDeOrden(orden).map((equipo, indice) => (
                  <li key={`${indice}-${equipo.equipo}`} className="rounded-lg border border-white/10 bg-white/[.04] p-3">
                    <p className="font-medium">{indice + 1}. {equipo.cantidad} × {equipo.equipo}</p>
                    <p className="mt-1 text-sm text-slate-300"><strong>Falla:</strong> {equipo.falla}</p>
                    {equipo.detalles && <p className="mt-1 text-sm text-slate-400"><strong>Detalles al recibir:</strong> {equipo.detalles}</p>}
                  </li>
                ))}
              </ul>
            </section>
          </div>
          <section className="grid gap-3 rounded-xl border border-white/10 bg-white/[.04] p-4 sm:grid-cols-3">
            <div>
              <p className="eyebrow">Presupuesto</p>
              <p className="mt-1 font-semibold">{orden.presupuesto === null ? 'Pendiente' : formatearCOP(orden.presupuesto)}</p>
            </div>
            <div>
              <p className="eyebrow">Valor cancelado</p>
              <p className="mt-1 text-xl font-bold text-emerald-300">{formatearCOP(totalAbonado)}</p>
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
                    <span>{formatearCOP(abono.monto)} · {abono.usuarioNombre}</span>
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
