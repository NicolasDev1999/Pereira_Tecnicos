import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  collection, doc, onSnapshot, query, runTransaction, serverTimestamp, Timestamp, where,
} from 'firebase/firestore'
import { db } from './firebase'
import { useSesion } from './auth'
import { formatearTelefono } from './formatos'
import { eliminarOrden as eliminarOrdenCompleta } from './eliminaciones'
import { CLASES_ESTADO, ETIQUETAS_ESTADO, type EstadoOrden } from './estados'
import {
  claveDia, desplazarPeriodo, etiquetaDia, etiquetaPeriodo, fechaComoDate, obtenerRangoPeriodo, type Periodo,
} from './periodos'

interface OrdenArchivada {
  id: string
  numero: string
  codigoSeguimiento?: string
  estado: EstadoOrden
  clienteNombre: string
  clienteTelefono: string
  equipo: string
  tecnicoId: string | null
  tecnicoNombre: string | null
  creadoEn: Timestamp | Date
  actualizadoEn?: Timestamp | Date
  entregadoEn?: Timestamp | Date | null
}

const TAMANO_PAGINA = 20
const opcionesPeriodo: { valor: Periodo; texto: string }[] = [
  { valor: 'dia', texto: 'Día' },
  { valor: 'semana', texto: 'Semana' },
  { valor: 'mes', texto: 'Mes' },
]

function fechaArchivo(orden: OrdenArchivada) {
  return fechaComoDate(orden.entregadoEn)
    ?? fechaComoDate(orden.actualizadoEn)
    ?? fechaComoDate(orden.creadoEn)
}

export default function ArchivoOrdenes() {
  const { user, perfil } = useSesion()
  const [ordenes, setOrdenes] = useState<OrdenArchivada[] | null>(null)
  const [aviso, setAviso] = useState('')
  const [ocupada, setOcupada] = useState('')
  const [busqueda, setBusqueda] = useState('')
  const [periodo, setPeriodo] = useState<Periodo>('semana')
  const [referencia, setReferencia] = useState(() => new Date())
  const [pagina, setPagina] = useState(1)

  useEffect(() => onSnapshot(
    query(collection(db, 'repairOrders'), where('estado', '==', 'entregado')),
    snapshot => {
      setOrdenes(snapshot.docs.map(documento =>
        ({ id: documento.id, ...documento.data() } as OrdenArchivada)))
      setAviso('')
    },
    error => {
      console.error('No se pudo cargar el archivo de órdenes.', error)
      setOrdenes([])
      setAviso(`No se pudo cargar el archivo. Verifica las reglas de Firestore y tu conexión. ${error.message}`)
    },
  ), [])

  useEffect(() => setPagina(1), [busqueda, periodo, referencia])

  const rango = obtenerRangoPeriodo(periodo, referencia)
  const ordenesFiltradas = useMemo(() => {
    const termino = busqueda.trim().toLocaleLowerCase()
    return (ordenes ?? []).filter(orden => {
      const fecha = fechaArchivo(orden)
      const dentroDelPeriodo = fecha !== null && fecha >= rango.inicio && fecha < rango.fin
      const coincideBusqueda = !termino || [
        orden.numero, orden.clienteNombre, orden.clienteTelefono, orden.equipo, orden.tecnicoNombre ?? '',
      ].some(valor => valor.toLocaleLowerCase().includes(termino))
      return dentroDelPeriodo && coincideBusqueda
    }).sort((a, b) => (fechaArchivo(b)?.getTime() ?? 0) - (fechaArchivo(a)?.getTime() ?? 0))
  }, [ordenes, busqueda, rango.inicio.getTime(), rango.fin.getTime()])

  const paginas = Math.max(1, Math.ceil(ordenesFiltradas.length / TAMANO_PAGINA))
  const paginaActual = Math.min(pagina, paginas)
  const paginaOrdenes = ordenesFiltradas.slice((paginaActual - 1) * TAMANO_PAGINA, paginaActual * TAMANO_PAGINA)
  const grupos = new Map<string, { fecha: Date; ordenes: OrdenArchivada[] }>()
  paginaOrdenes.forEach(orden => {
    const fecha = fechaArchivo(orden)
    if (!fecha) return
    const clave = claveDia(fecha)
    const grupo = grupos.get(clave) ?? { fecha, ordenes: [] }
    grupo.ordenes.push(orden)
    grupos.set(clave, grupo)
  })

  async function reabrirPorGarantia(orden: OrdenArchivada) {
    if (!user || !perfil) {
      setAviso('La sesión no está disponible. Vuelve a iniciar sesión.')
      return
    }
    setOcupada(orden.id)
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
      setAviso(`La orden ${orden.numero} se reabrió por garantía y volvió a las órdenes activas.`)
    } catch (error) {
      console.error(`No se pudo reabrir por garantía la orden ${orden.numero}.`, error)
      setAviso(error instanceof Error ? error.message : 'No se pudo reabrir la orden. Revisa las reglas publicadas y vuelve a intentar.')
    } finally {
      setOcupada('')
    }
  }

  async function borrarOrden(orden: OrdenArchivada) {
    if (!window.confirm(
      `¿Estás seguro de eliminar la orden ${orden.numero}? Se borrarán también su historial, pagos, custodia, alertas, seguimiento público y notas técnicas. Esta acción no se puede deshacer.`,
    )) return
    setOcupada(orden.id)
    setAviso('')
    try {
      await eliminarOrdenCompleta(orden)
      setAviso(`La orden ${orden.numero} y sus datos asociados fueron eliminados.`)
    } catch (error) {
      console.error(`No se pudo eliminar la orden ${orden.id}.`, error)
      setAviso(error instanceof Error ? error.message : 'No se pudo eliminar la orden. Revisa los permisos de Firestore y vuelve a intentar.')
    } finally {
      setOcupada('')
    }
  }

  return (
    <section className="grid gap-5">
      <header className="panel">
        <p className="eyebrow">Historial del taller</p>
        <h1 className="mt-2 text-3xl font-bold">Archivo de órdenes entregadas</h1>
        <p className="mt-2 text-sm text-stone-300">Las órdenes entregadas se organizan por fecha de entrega. Las órdenes activas siguen en el tablero.</p>
        <p className="mt-2 text-xs text-stone-500">Las órdenes antiguas sin fecha de entrega registrada usan su última actualización como referencia.</p>
      </header>

      <section className="panel grid gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2" aria-label="Periodo del archivo">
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
              disabled={obtenerRangoPeriodo(periodo, referencia).fin > new Date()}
              onClick={() => setReferencia(actual => desplazarPeriodo(periodo, actual, 1))}>→</button>
          </div>
        </div>

        <div className="flex flex-wrap items-end justify-between gap-3">
          <label className="min-w-64 flex-1">Buscar en el archivo
            <input className="campo" type="search" value={busqueda}
              onChange={evento => setBusqueda(evento.target.value)}
              placeholder="Número, cliente, teléfono, equipo o técnico" />
          </label>
          <span className="badge badge--muted">{ordenesFiltradas.length} órdenes en el periodo</span>
        </div>

        {aviso && <p role="status" className="text-orange-300">{aviso}</p>}
        {ordenes === null ? <p className="text-stone-400">Cargando archivo…</p>
          : ordenesFiltradas.length === 0
            ? <p className="text-stone-400">No hay órdenes entregadas en este periodo.</p>
            : <div className="grid gap-5">
              {[...grupos.entries()].map(([clave, grupo]) => (
                <section key={clave} className="grid gap-3">
                  <h2 className="font-semibold capitalize text-stone-300">{etiquetaDia(grupo.fecha)}</h2>
                  {grupo.ordenes.map(orden => (
                    <article key={orden.id} className="panel grid gap-3 sm:grid-cols-[1fr_auto] sm:items-center">
                      <div>
                        <p className="font-semibold">{orden.numero} · {orden.equipo}</p>
                        <p className="mt-1 text-sm text-stone-400">{orden.clienteNombre} · {formatearTelefono(orden.clienteTelefono)}</p>
                        <p className="mt-1 text-xs text-stone-500">
                          {orden.tecnicoNombre ? `Técnico: ${orden.tecnicoNombre} · ` : ''}Entregada: {fechaArchivo(orden)?.toLocaleString('es-CO')}
                        </p>
                        <span className={`badge mt-2 ${CLASES_ESTADO.entregado}`}>{ETIQUETAS_ESTADO.entregado}</span>
                      </div>
                      <div className="flex flex-wrap gap-3">
                        <Link className="text-orange-300 underline" to={`/ordenes/${orden.id}/comprobante`}>Comprobante</Link>
                        {perfil?.rol === 'admin' && <Link className="text-orange-300 underline" to={`/ordenes/${orden.id}/editar`}>Corregir datos</Link>}
                        <button className="text-sm text-orange-300 underline" disabled={ocupada === orden.id}
                          onClick={() => void reabrirPorGarantia(orden)}>
                          {ocupada === orden.id ? 'Procesando…' : 'Reabrir por garantía'}
                        </button>
                        {perfil?.rol === 'admin' && (
                          <button className="text-sm text-red-300 underline" disabled={Boolean(ocupada)}
                            onClick={() => void borrarOrden(orden)}>
                            {ocupada === orden.id ? 'Eliminando…' : 'Eliminar'}
                          </button>
                        )}
                      </div>
                    </article>
                  ))}
                </section>
              ))}
              {paginas > 1 && <div className="flex items-center justify-center gap-3">
                <button className="boton-secundario" disabled={paginaActual === 1}
                  onClick={() => setPagina(actual => Math.max(1, actual - 1))}>Anterior</button>
                <span className="text-sm text-stone-400">Página {paginaActual} de {paginas}</span>
                <button className="boton-secundario" disabled={paginaActual === paginas}
                  onClick={() => setPagina(actual => Math.min(paginas, actual + 1))}>Siguiente</button>
              </div>}
            </div>}
      </section>
    </section>
  )
}
