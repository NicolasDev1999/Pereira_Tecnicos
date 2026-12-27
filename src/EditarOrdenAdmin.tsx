import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  collection, doc, onSnapshot, runTransaction, serverTimestamp, Timestamp,
} from 'firebase/firestore'
import { db } from './firebase'
import { useSesion } from './auth'
import { codigoSeguimientoValido, tokensBusqueda } from './formatos'
import { CLASES_ESTADO, ETIQUETAS_ESTADO, type EstadoOrden } from './estados'

interface Cliente {
  id: string
  nombre: string
  telefono: string
  correo: string
}

interface EquipoOrden {
  equipo: string
  falla: string
  cantidad?: number
  detalles?: string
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
  estado: EstadoOrden
  prioridad: string
  fechaEstimada: Timestamp | Date | null
  presupuesto: number | null
  totalAbonado?: number
  creadoEn: Timestamp | Date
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

function fechaParaInput(valor: Timestamp | Date | null) {
  if (!valor) return ''
  const fecha = valor instanceof Timestamp ? valor.toDate() : valor
  return `${fecha.getFullYear()}-${String(fecha.getMonth() + 1).padStart(2, '0')}-${String(fecha.getDate()).padStart(2, '0')}`
}

function formularioDesdeOrden(orden: Orden): FormularioOrden {
  const equipos = orden.equipos?.length ? orden.equipos : [{ equipo: orden.equipo, falla: orden.falla }]
  return {
    clienteId: orden.clienteId,
    equipos: equipos.map(equipo => ({
      equipo: equipo.equipo,
      falla: equipo.falla,
      cantidad: String(equipo.cantidad ?? 1),
      detalles: equipo.detalles ?? '',
    })),
    prioridad: orden.prioridad,
    fechaEstimada: fechaParaInput(orden.fechaEstimada),
    presupuesto: orden.presupuesto === null ? '' : String(orden.presupuesto),
  }
}

export default function EditarOrdenAdmin() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const { perfil } = useSesion()
  const [orden, setOrden] = useState<Orden | null>(null)
  const [formulario, setFormulario] = useState<FormularioOrden | null>(null)
  const [clientes, setClientes] = useState<Cliente[] | null>(null)
  const [cargando, setCargando] = useState(true)
  const [guardando, setGuardando] = useState(false)
  const [aviso, setAviso] = useState('')

  useEffect(() => {
    setOrden(null)
    setFormulario(null)
    setCargando(true)
    return onSnapshot(doc(db, 'repairOrders', id), snapshot => {
      if (!snapshot.exists()) {
        setOrden(null)
        setFormulario(null)
        setCargando(false)
        return
      }
      const actual = { id: snapshot.id, ...snapshot.data() } as Orden
      setOrden(actual)
      setFormulario(actual => actual ?? formularioDesdeOrden({ id: snapshot.id, ...snapshot.data() } as Orden))
      setCargando(false)
    }, error => {
      console.error(`No se pudo cargar la orden ${id} para editarla.`, error)
      setAviso('No se pudo cargar la orden. Verifica las reglas de Firestore y tu conexión.')
      setCargando(false)
    })
  }, [id])

  useEffect(() => onSnapshot(collection(db, 'customers'),
    snapshot => setClientes(snapshot.docs.map(documento => ({ id: documento.id, ...documento.data() } as Cliente))),
    error => {
      console.error('No se pudieron cargar los clientes para corregir la orden.', error)
      setClientes([])
      setAviso('No se pudieron cargar los clientes. Verifica las reglas de Firestore.')
    }), [])

  function actualizarEquipo(indice: number, campo: keyof EquipoFormulario, valor: string) {
    setFormulario(actual => actual ? ({
      ...actual,
      equipos: actual.equipos.map((equipo, i) => i === indice ? { ...equipo, [campo]: valor } : equipo),
    }) : actual)
  }

  async function guardar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    if (!orden || !formulario || perfil?.rol !== 'admin') return
    const cliente = clientes?.find(item => item.id === formulario.clienteId)
    if (!cliente) {
      setAviso('Selecciona un cliente registrado.')
      return
    }

    const equipos = formulario.equipos.map(({ equipo, falla, cantidad, detalles }) => ({
      equipo: equipo.trim(),
      falla: falla.trim(),
      cantidad: Number(cantidad),
      detalles: detalles.trim(),
    }))
    if (equipos.length === 0 || equipos.some(equipo =>
      equipo.equipo.length < 2 || equipo.falla.length < 2
      || !Number.isSafeInteger(equipo.cantidad) || equipo.cantidad < 1
      || equipo.detalles.length > 500
    )) {
      setAviso('Cada equipo debe tener nombre, falla, cantidad entera mayor que cero y hasta 500 caracteres de detalles.')
      return
    }

    const presupuesto = formulario.presupuesto.trim() ? Number(formulario.presupuesto) : null
    if (presupuesto !== null && (!Number.isSafeInteger(presupuesto) || presupuesto < 0)) {
      setAviso('El presupuesto debe ser un valor entero de pesos, igual o mayor que cero.')
      return
    }
    if (presupuesto !== null && presupuesto < (orden.totalAbonado ?? 0)) {
      setAviso('El presupuesto no puede quedar por debajo de los pagos registrados. Corrige primero los pagos si es necesario.')
      return
    }

    const equipoResumen = equipos.map(equipo => `${equipo.cantidad} × ${equipo.equipo}`).join(' · ')
    const fallaResumen = equipos.map((equipo, indice) =>
      `${indice + 1}. ${equipo.cantidad} × ${equipo.equipo}: ${equipo.falla}${equipo.detalles ? ` (Recepción: ${equipo.detalles})` : ''}`,
    ).join(' | ')
    const fechaEstimada = formulario.fechaEstimada
      ? new Date(`${formulario.fechaEstimada}T12:00:00`)
      : null

    setGuardando(true)
    setAviso('')
    try {
      await runTransaction(db, async transaction => {
        const ordenRef = doc(db, 'repairOrders', orden.id)
        const clienteRef = doc(db, 'customers', cliente.id)
        const [ordenSnapshot, clienteSnapshot] = await Promise.all([
          transaction.get(ordenRef),
          transaction.get(clienteRef),
        ])
        if (!ordenSnapshot.exists() || !clienteSnapshot.exists()) {
          throw new Error('La orden o el cliente ya no existen.')
        }
        const actual = ordenSnapshot.data()
        const totalAbonado = typeof actual.totalAbonado === 'number' ? actual.totalAbonado : 0
        if (presupuesto !== null && presupuesto < totalAbonado) {
          throw new Error('El presupuesto no puede quedar por debajo de los pagos registrados.')
        }
        const ahora = serverTimestamp()
        transaction.update(ordenRef, {
          clienteId: cliente.id,
          clienteNombre: clienteSnapshot.data().nombre,
          clienteCorreo: clienteSnapshot.data().correo ?? '',
          clienteTelefono: clienteSnapshot.data().telefono,
          equipo: equipoResumen,
          falla: fallaResumen,
          equipos,
          prioridad: formulario.prioridad,
          fechaEstimada,
          presupuesto,
          searchTokens: tokensBusqueda(`${actual.numero} ${clienteSnapshot.data().nombre} ${clienteSnapshot.data().telefono} ${fallaResumen}`),
          actualizadoEn: ahora,
        })

        if (typeof actual.codigoSeguimiento === 'string' && codigoSeguimientoValido(actual.codigoSeguimiento)) {
          transaction.set(doc(db, 'publicOrderStatus', actual.codigoSeguimiento), {
            orderId: orden.id,
            numero: actual.numero,
            equipo: equipoResumen,
            estado: actual.estado,
            fechaEstimada,
            actualizadoEn: ahora,
          })
        }
      })
      setAviso(`Los datos de ${orden.numero} fueron corregidos. El estado y los historiales se conservaron.`)
    } catch (error) {
      console.error(`No se pudieron guardar las correcciones de ${orden.numero}.`, error)
      setAviso(error instanceof Error
        ? error.message
        : 'No se pudieron guardar las correcciones. Verifica las reglas de Firestore y tu conexión.')
    } finally {
      setGuardando(false)
    }
  }

  if (perfil?.rol !== 'admin') return <p role="alert">Solo administración puede corregir los datos de una orden.</p>
  if (cargando) return <p>Cargando orden…</p>
  if (!orden || !formulario) {
    return <section className="grid gap-3"><p role="alert">{aviso || 'No se encontró la orden.'}</p><Link className="enlace" to="/ordenes">Volver a órdenes</Link></section>
  }

  const clienteSeleccionado = clientes?.find(cliente => cliente.id === formulario.clienteId)
  return (
    <section className="mx-auto grid max-w-4xl gap-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Corrección administrativa</p>
          <h1 className="mt-2 text-3xl font-bold">{orden.numero}</h1>
          <p className="mt-1 text-sm text-slate-400">Los estados, el historial y los códigos del sistema no se editan aquí.</p>
        </div>
        <span className={`badge ${CLASES_ESTADO[orden.estado]}`}>{ETIQUETAS_ESTADO[orden.estado]}</span>
      </header>

      <form onSubmit={guardar} className="panel grid gap-4 md:grid-cols-2">
        <label className="md:col-span-2">Cliente de esta orden
          <select className="campo mt-1" required value={formulario.clienteId}
            onChange={evento => setFormulario({ ...formulario, clienteId: evento.target.value })}>
            <option value="">Selecciona un cliente</option>
            {(clientes ?? []).map(cliente =>
              <option key={cliente.id} value={cliente.id}>{cliente.nombre} · {cliente.telefono}</option>)}
          </select>
          {clienteSeleccionado && <span className="mt-1 block text-xs text-slate-400">
            {clienteSeleccionado.correo || 'Sin correo'} · Para corregir teléfono, nombre o dirección del cliente, edítalo en Clientes.
          </span>}
        </label>

        <div className="md:col-span-2 grid gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">Equipos recibidos</h2>
            <button type="button" className="boton-secundario"
              onClick={() => setFormulario(actual => actual ? ({
                ...actual,
                equipos: [...actual.equipos, { equipo: '', falla: '', cantidad: '1', detalles: '' }],
              }) : actual)}>
              Agregar renglón
            </button>
          </div>
          {formulario.equipos.map((equipo, indice) => (
            <fieldset key={indice} className="grid gap-3 rounded-xl border border-slate-700 p-3 sm:grid-cols-2">
              <div className="flex items-center justify-between gap-3 sm:col-span-2">
                <legend className="font-medium">Renglón {indice + 1}</legend>
                {formulario.equipos.length > 1 && <button type="button" className="text-sm text-red-300 underline"
                  onClick={() => setFormulario(actual => actual ? ({
                    ...actual, equipos: actual.equipos.filter((_, i) => i !== indice),
                  }) : actual)}>
                  Quitar
                </button>}
              </div>
              <label>Equipo
                <input className="campo mt-1" required minLength={2} value={equipo.equipo}
                  onChange={evento => actualizarEquipo(indice, 'equipo', evento.target.value)} />
              </label>
              <label>Cantidad recibida
                <input className="campo mt-1" type="number" min="1" step="1" required value={equipo.cantidad}
                  onChange={evento => actualizarEquipo(indice, 'cantidad', evento.target.value)} />
              </label>
              <label className="sm:col-span-2">Detalles físicos al recibir
                <textarea className="campo mt-1 min-h-16" maxLength={500} value={equipo.detalles}
                  onChange={evento => actualizarEquipo(indice, 'detalles', evento.target.value)} />
              </label>
              <label className="sm:col-span-2">Falla reportada
                <textarea className="campo mt-1 min-h-20" required minLength={2} value={equipo.falla}
                  onChange={evento => actualizarEquipo(indice, 'falla', evento.target.value)} />
              </label>
            </fieldset>
          ))}
        </div>

        <label>Prioridad
          <select className="campo mt-1" value={formulario.prioridad}
            onChange={evento => setFormulario({ ...formulario, prioridad: evento.target.value })}>
            <option value="normal">Normal</option>
            <option value="alta">Alta</option>
          </select>
        </label>
        <label>Fecha estimada
          <input className="campo mt-1" type="date" value={formulario.fechaEstimada}
            onChange={evento => setFormulario({ ...formulario, fechaEstimada: evento.target.value })} />
        </label>
        <label className="md:col-span-2">Presupuesto total (COP)
          <input className="campo mt-1" type="number" min="0" step="1" value={formulario.presupuesto}
            onChange={evento => setFormulario({ ...formulario, presupuesto: evento.target.value })} />
        </label>
        {aviso && <p role="status" className="md:col-span-2 text-orange-300">{aviso}</p>}
        <div className="md:col-span-2 flex flex-wrap gap-3">
          <button className="boton" disabled={guardando || clientes === null}>
            {guardando ? 'Guardando…' : 'Guardar correcciones'}
          </button>
          <button type="button" className="boton-secundario" disabled={guardando} onClick={() => navigate(-1)}>
            Volver
          </button>
        </div>
      </form>
    </section>
  )
}
