import { useEffect, useState } from 'react'
import {
  collection, getAggregateFromServer, getCountFromServer, getDocs, query, sum, where,
  type DocumentData, type Query,
} from 'firebase/firestore'
import { db } from './firebase'
import { formatearCOP } from './formatos'
import { ETIQUETAS_ESTADO, type EstadoOrden } from './estados'
import {
  desplazarPeriodo, etiquetaPeriodo, fechaComoDate, obtenerRangoPeriodo, type Periodo,
} from './periodos'

interface EstadoEstadistica {
  estado: EstadoOrden
  cantidad: number
}

interface Estadisticas {
  ordenesTotales: number
  ordenesPeriodo: number
  entregasPeriodo: number
  clientesTotales: number
  clientesPeriodo: number
  abonado: number
  porEstado: EstadoEstadistica[]
}

const estados: EstadoOrden[] = [
  'recibido', 'diagnostico', 'reparacion', 'esperando_repuesto', 'listo', 'no_reparable', 'entregado',
]
const opcionesPeriodo: { valor: Periodo; texto: string }[] = [
  { valor: 'dia', texto: 'Día' },
  { valor: 'semana', texto: 'Semana' },
  { valor: 'mes', texto: 'Mes' },
]
async function contar(consulta: Query<DocumentData>) {
  const resultado = await getCountFromServer(consulta)
  return resultado.data().count
}

async function contarEntregas(inicio: Date, fin: Date) {
  const snapshot = await getDocs(query(collection(db, 'repairOrders'), where('estado', '==', 'entregado')))
  return snapshot.docs.filter(documento => {
    const datos = documento.data()
    const fecha = fechaComoDate(datos.entregadoEn)
      ?? fechaComoDate(datos.actualizadoEn)
      ?? fechaComoDate(datos.creadoEn)
    return fecha !== null && fecha >= inicio && fecha < fin
  }).length
}

export default function DashboardAdmin() {
  const [periodo, setPeriodo] = useState<Periodo>('semana')
  const [referencia, setReferencia] = useState(() => new Date())
  const [estadisticas, setEstadisticas] = useState<Estadisticas | null>(null)
  const [cargando, setCargando] = useState(true)
  const [aviso, setAviso] = useState('')
  const rango = obtenerRangoPeriodo(periodo, referencia)
  const inicio = rango.inicio.getTime()
  const fin = rango.fin.getTime()

  useEffect(() => {
    let vigente = true
    async function cargar() {
      setCargando(true)
      setAviso('')
      try {
        const desde = new Date(inicio)
        const hasta = new Date(fin)
        const [ordenesTotales, ordenesPeriodo, entregasPeriodo, clientesTotales, clientesPeriodo, sumaAbonos, porEstado] =
          await Promise.all([
            contar(query(collection(db, 'repairOrders'))),
            contar(query(collection(db, 'repairOrders'),
              where('creadoEn', '>=', desde), where('creadoEn', '<', hasta))),
            contarEntregas(desde, hasta),
            contar(query(collection(db, 'customers'))),
            contar(query(collection(db, 'customers'),
              where('creadoEn', '>=', desde), where('creadoEn', '<', hasta))),
            getAggregateFromServer(collection(db, 'repairOrders'), {
              abonado: sum('totalAbonado'),
            }),
            Promise.all(estados.map(async estado => ({
              estado,
              cantidad: await contar(query(collection(db, 'repairOrders'), where('estado', '==', estado))),
            }))),
          ])
        if (vigente) {
          setEstadisticas({
            ordenesTotales,
            ordenesPeriodo,
            entregasPeriodo,
            clientesTotales,
            clientesPeriodo,
            abonado: sumaAbonos.data().abonado ?? 0,
            porEstado,
          })
        }
      } catch (error) {
        console.error('No se pudieron cargar las estadísticas del administrador.', error)
        if (vigente) {
          setAviso(`No se pudieron cargar las estadísticas. Verifica los permisos de Firestore y tu conexión. ${error instanceof Error ? error.message : String(error)}`)
        }
      } finally {
        if (vigente) setCargando(false)
      }
    }
    void cargar()
    return () => { vigente = false }
  }, [inicio, fin])

  const maximoEstado = Math.max(1, ...(estadisticas?.porEstado.map(dato => dato.cantidad) ?? []))
  const siguienteDeshabilitado = rango.fin > new Date()

  return (
    <section className="grid gap-5">
      <header className="panel">
        <p className="eyebrow">Solo administración</p>
        <h1 className="mt-2 text-3xl font-bold">Estadísticas del taller</h1>
        <p className="mt-2 text-sm text-stone-300">Resumen del flujo de órdenes, clientes y pagos.</p>
        <p className="mt-2 text-xs text-stone-500">Las órdenes antiguas sin fecha de entrega registrada usan su última actualización como referencia.</p>
      </header>

      <div className="panel flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2" aria-label="Periodo de estadísticas">
          {opcionesPeriodo.map(opcion => (
            <button key={opcion.valor} type="button" className="boton--filtro"
              aria-pressed={periodo === opcion.valor}
              onClick={() => { setPeriodo(opcion.valor); setReferencia(new Date()) }}>
              {opcion.texto}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-3">
          <button type="button" className="boton-secundario" aria-label="Periodo anterior"
            onClick={() => setReferencia(actual => desplazarPeriodo(periodo, actual, -1))}>←</button>
          <strong className="min-w-36 text-center">{etiquetaPeriodo(periodo, referencia)}</strong>
          <button type="button" className="boton-secundario" aria-label="Periodo siguiente"
            disabled={siguienteDeshabilitado}
            onClick={() => setReferencia(actual => desplazarPeriodo(periodo, actual, 1))}>→</button>
        </div>
      </div>

      {aviso && <p role="alert" className="text-amber-300">{aviso}</p>}
      {cargando && <p className="text-sm text-stone-400">Actualizando estadísticas…</p>}
      {estadisticas && <>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <article className="panel"><p className="eyebrow">Órdenes recibidas · periodo</p><p className="mt-2 text-3xl font-bold">{estadisticas.ordenesPeriodo}</p></article>
          <article className="panel"><p className="eyebrow">Entregas · periodo</p><p className="mt-2 text-3xl font-bold">{estadisticas.entregasPeriodo}</p></article>
          <article className="panel"><p className="eyebrow">Clientes nuevos · periodo</p><p className="mt-2 text-3xl font-bold">{estadisticas.clientesPeriodo}</p></article>
          <article className="panel"><p className="eyebrow">Clientes registrados</p><p className="mt-2 text-3xl font-bold">{estadisticas.clientesTotales}</p></article>
          <article className="panel"><p className="eyebrow">Abonado acumulado</p><p className="mt-2 text-xl font-bold">{formatearCOP(estadisticas.abonado)}</p></article>
        </div>

        <section className="panel grid gap-4">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <p className="eyebrow">Estado actual</p>
              <h2 className="mt-1 text-xl font-semibold">Órdenes por estado</h2>
            </div>
            <span className="badge badge--muted">{estadisticas.ordenesTotales} órdenes totales</span>
          </div>
          <div className="grid gap-3">
            {estadisticas.porEstado.map(dato => (
              <div key={dato.estado} className="grid gap-2 sm:grid-cols-[10rem_1fr_3rem] sm:items-center">
                <span className="text-sm text-stone-300">{ETIQUETAS_ESTADO[dato.estado]}</span>
                <div className="h-3 overflow-hidden rounded-full bg-white/10">
                  <div className="h-full rounded-full bg-orange-400 transition-[width]"
                    style={{ width: `${dato.cantidad ? Math.max(4, dato.cantidad / maximoEstado * 100) : 0}%` }} />
                </div>
                <strong className="text-right">{dato.cantidad}</strong>
              </div>
            ))}
          </div>
        </section>
      </>}
    </section>
  )
}
