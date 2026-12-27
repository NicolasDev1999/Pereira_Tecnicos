import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { collection, doc, onSnapshot, runTransaction, serverTimestamp } from 'firebase/firestore'
import { db } from './firebase'
import { codigoCliente, formatearTelefono } from './formatos'
import { eliminarCliente } from './eliminaciones'
import { useSesion } from './auth'

interface Cliente {
  id: string
  nombre: string
  telefono: string
  telefonoClave?: string
  correo: string
  direccion: string
}

const formularioInicial = { nombre: '', telefono: '', correo: '', direccion: '' }
type FormularioCliente = typeof formularioInicial
const CLIENTES_POR_PAGINA = 20

export default function Clientes() {
  const { perfil } = useSesion()
  const [clientes, setClientes] = useState<Cliente[] | null>(null)
  const [formulario, setFormulario] = useState(formularioInicial)
  const [clienteEditando, setClienteEditando] = useState<Cliente | null>(null)
  const [formularioEdicion, setFormularioEdicion] = useState<FormularioCliente>(formularioInicial)
  const [busqueda, setBusqueda] = useState('')
  const [aviso, setAviso] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [eliminandoId, setEliminandoId] = useState('')
  const [pagina, setPagina] = useState(1)

  useEffect(() => onSnapshot(collection(db, 'customers'),
    snapshot => {
      setClientes(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as Cliente)))
      setAviso('')
    },
    error => {
      console.error('No se pudo cargar la lista de clientes.', error)
      setAviso('No se pudieron cargar los clientes. Verifica las reglas de Firestore y tu conexión.')
      setClientes([])
    }), [])

  const visibles = useMemo(() => {
    const termino = busqueda.trim().toLocaleLowerCase()
    return (clientes ?? []).filter(cliente =>
      [codigoCliente(cliente.id), cliente.nombre, cliente.telefono, cliente.correo]
        .some(valor => valor?.toLocaleLowerCase().includes(termino)))
  }, [clientes, busqueda])
  const paginas = Math.max(1, Math.ceil(visibles.length / CLIENTES_POR_PAGINA))
  const paginaActual = Math.min(pagina, paginas)
  const clientesPagina = visibles.slice(
    (paginaActual - 1) * CLIENTES_POR_PAGINA,
    paginaActual * CLIENTES_POR_PAGINA,
  )

  async function crearCliente(ev: FormEvent) {
    ev.preventDefault()
    setAviso('')
    const telefonoClave = formulario.telefono.replace(/\D/g, '')
    if (telefonoClave.length < 7 || telefonoClave.length > 15) {
      setAviso('El teléfono debe tener entre 7 y 15 dígitos.')
      return
    }

    setOcupado(true)
    const clienteRef = doc(collection(db, 'customers'))
    const claveRef = doc(db, 'customerKeys', telefonoClave)
    try {
      await runTransaction(db, async transaction => {
        const existente = await transaction.get(claveRef)
        if (existente.exists()) throw new Error('Ya existe un cliente registrado con ese teléfono.')
        const ahora = serverTimestamp()
        transaction.set(clienteRef, {
          nombre: formulario.nombre.trim(),
          telefono: formulario.telefono.trim(),
          telefonoClave,
          correo: formulario.correo.trim(),
          direccion: formulario.direccion.trim(),
          creadoEn: ahora,
          actualizadoEn: ahora,
        })
        transaction.set(claveRef, { customerId: clienteRef.id })
      })
      setFormulario(formularioInicial)
      setAviso('Cliente guardado.')
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('Ya existe')) {
        setAviso(error.message)
      } else {
        console.error('No se pudo crear el cliente.', error)
        setAviso('No se pudo guardar el cliente. Verifica las reglas de Firestore y tu conexión.')
      }
    } finally {
      setOcupado(false)
    }
  }

  async function borrarCliente(cliente: Cliente) {
    if (!window.confirm(`¿Estás seguro de eliminar al cliente ${cliente.nombre}? Si tiene órdenes, primero tendrás que eliminarlas.`)) return
    setEliminandoId(cliente.id)
    setAviso('')
    try {
      await eliminarCliente(cliente)
      setAviso(`Cliente ${cliente.nombre} eliminado.`)
    } catch (error) {
      console.error(`No se pudo eliminar al cliente ${cliente.id}.`, error)
      setAviso(error instanceof Error ? error.message : 'No se pudo eliminar el cliente.')
    } finally {
      setEliminandoId('')
    }
  }

  function iniciarEdicion(cliente: Cliente) {
    setClienteEditando(cliente)
    setFormularioEdicion({
      nombre: cliente.nombre,
      telefono: cliente.telefono,
      correo: cliente.correo ?? '',
      direccion: cliente.direccion ?? '',
    })
    setAviso('')
  }

  async function actualizarCliente(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    if (!clienteEditando || perfil?.rol !== 'admin') return
    const telefonoClave = formularioEdicion.telefono.replace(/\D/g, '')
    if (telefonoClave.length < 7 || telefonoClave.length > 15) {
      setAviso('El teléfono debe tener entre 7 y 15 dígitos.')
      return
    }

    setOcupado(true)
    setAviso('')
    const clienteRef = doc(db, 'customers', clienteEditando.id)
    const claveAnterior = clienteEditando.telefonoClave ?? clienteEditando.telefono.replace(/\D/g, '')
    const claveAnteriorRef = doc(db, 'customerKeys', claveAnterior)
    const claveNuevaRef = doc(db, 'customerKeys', telefonoClave)
    try {
      await runTransaction(db, async transaction => {
        const clienteSnapshot = await transaction.get(clienteRef)
        const anteriorSnapshot = await transaction.get(claveAnteriorRef)
        const nuevaSnapshot = telefonoClave === claveAnterior
          ? anteriorSnapshot
          : await transaction.get(claveNuevaRef)
        if (!clienteSnapshot.exists()) throw new Error('El cliente ya no existe.')
        if (anteriorSnapshot.exists() && anteriorSnapshot.data().customerId !== clienteEditando.id) {
          throw new Error('La clave telefónica actual pertenece a otro cliente. No se modificó ningún dato.')
        }
        if (nuevaSnapshot.exists() && nuevaSnapshot.data().customerId !== clienteEditando.id) {
          throw new Error('Ya existe otro cliente registrado con ese teléfono.')
        }

        const ahora = serverTimestamp()
        transaction.update(clienteRef, {
          nombre: formularioEdicion.nombre.trim(),
          telefono: formularioEdicion.telefono.trim(),
          telefonoClave,
          correo: formularioEdicion.correo.trim(),
          direccion: formularioEdicion.direccion.trim(),
          actualizadoEn: ahora,
        })
        if (claveAnterior !== telefonoClave && anteriorSnapshot.exists()) {
          transaction.delete(claveAnteriorRef)
        }
        if (!nuevaSnapshot.exists()) {
          transaction.set(claveNuevaRef, { customerId: clienteEditando.id })
        }
      })
      setAviso(`Datos de ${formularioEdicion.nombre.trim()} actualizados. Las órdenes existentes conservan sus datos históricos hasta corregirlas individualmente.`)
      setClienteEditando(null)
    } catch (error) {
      console.error(`No se pudo actualizar el cliente ${clienteEditando.id}.`, error)
      setAviso(error instanceof Error
        ? error.message
        : 'No se pudo actualizar el cliente. Verifica las reglas de Firestore y tu conexión.')
    } finally {
      setOcupado(false)
    }
  }

  return (
    <section className="grid gap-5">
      <div>
        <h1 className="text-2xl font-semibold">Clientes</h1>
        <p className="mt-1 text-sm text-slate-400">No necesitas pedir documentos: cada cliente recibe un ID automático.</p>
      </div>

      <form onSubmit={crearCliente} className="panel grid gap-3 md:grid-cols-2">
        <label>Nombre
          <input className="campo" required minLength={2} value={formulario.nombre}
            onChange={e => setFormulario({ ...formulario, nombre: e.target.value })} />
        </label>
        <label>Teléfono
          <input className="campo" type="tel" required value={formulario.telefono}
            onChange={e => setFormulario({ ...formulario, telefono: e.target.value })} />
        </label>
        <label>Correo
          <input className="campo" type="email" value={formulario.correo}
            onChange={e => setFormulario({ ...formulario, correo: e.target.value })} />
        </label>
        <label className="md:col-span-2">Dirección
          <input className="campo" value={formulario.direccion}
            onChange={e => setFormulario({ ...formulario, direccion: e.target.value })} />
        </label>
        <div className="md:col-span-2">
          <button className="boton" disabled={ocupado}>{ocupado ? 'Guardando…' : 'Guardar cliente'}</button>
        </div>
      </form>

      {aviso && <p role="status" className="text-orange-300">{aviso}</p>}

      {clienteEditando && <form onSubmit={actualizarCliente} className="panel grid gap-3 md:grid-cols-2">
        <div className="md:col-span-2 flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">Editar {clienteEditando.nombre}</h2>
          <button type="button" className="text-sm underline" disabled={ocupado} onClick={() => setClienteEditando(null)}>Cancelar</button>
        </div>
        <label>Nombre
          <input className="campo" required minLength={2} value={formularioEdicion.nombre}
            onChange={evento => setFormularioEdicion({ ...formularioEdicion, nombre: evento.target.value })} />
        </label>
        <label>Teléfono
          <input className="campo" type="tel" required value={formularioEdicion.telefono}
            onChange={evento => setFormularioEdicion({ ...formularioEdicion, telefono: evento.target.value })} />
        </label>
        <label>Correo
          <input className="campo" type="email" value={formularioEdicion.correo}
            onChange={evento => setFormularioEdicion({ ...formularioEdicion, correo: evento.target.value })} />
        </label>
        <label>Dirección
          <input className="campo" value={formularioEdicion.direccion}
            onChange={evento => setFormularioEdicion({ ...formularioEdicion, direccion: evento.target.value })} />
        </label>
        <button className="boton md:col-span-2" disabled={ocupado}>
          {ocupado ? 'Guardando…' : 'Guardar cambios del cliente'}
        </button>
      </form>}

      <div className="panel grid gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">Clientes registrados</h2>
          <input className="campo max-w-sm" aria-label="Buscar clientes" placeholder="Buscar por ID, nombre, teléfono o correo"
            value={busqueda} onChange={e => { setBusqueda(e.target.value); setPagina(1) }} />
        </div>
        {clientes === null ? <p>Cargando clientes…</p> : visibles.length === 0
          ? <p className="text-slate-400">{busqueda ? 'No hay clientes que coincidan.' : 'Aún no hay clientes registrados.'}</p>
          : <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead><tr className="text-slate-400"><th className="py-2">ID cliente</th><th>Nombre</th><th>Teléfono</th><th>Correo</th>{perfil?.rol === 'admin' && <th>Acciones</th>}</tr></thead>
              <tbody>{clientesPagina.map(cliente =>
                <tr key={cliente.id} className="border-t border-slate-700">
                  <td className="py-2 font-mono text-sm">{codigoCliente(cliente.id)}</td>
                  <td>{cliente.nombre}</td>
                  <td>{formatearTelefono(cliente.telefono)}</td>
                  <td>{cliente.correo || '—'}</td>
                  {perfil?.rol === 'admin' && <td>
                    <button className="mr-3 text-sm text-orange-300 underline disabled:opacity-40"
                      disabled={ocupado || Boolean(eliminandoId)}
                      onClick={() => iniciarEdicion(cliente)}>Editar</button>
                    <button className="text-sm text-red-300 underline disabled:opacity-40"
                      disabled={Boolean(eliminandoId) || ocupado}
                      onClick={() => void borrarCliente(cliente)}>
                      {eliminandoId === cliente.id ? 'Eliminando…' : 'Eliminar'}
                    </button>
                  </td>}
                </tr>)}
              </tbody>
            </table>
            {paginas > 1 && <div className="mt-4 flex items-center justify-between gap-3">
              <span className="text-sm text-slate-400">
                Mostrando {(paginaActual - 1) * CLIENTES_POR_PAGINA + 1}–{Math.min(paginaActual * CLIENTES_POR_PAGINA, visibles.length)} de {visibles.length}
              </span>
              <div className="flex items-center gap-2">
                <button className="boton-secundario" disabled={paginaActual === 1}
                  onClick={() => setPagina(actual => Math.max(1, actual - 1))}>Anterior</button>
                <span className="text-sm text-slate-400">{paginaActual}/{paginas}</span>
                <button className="boton-secundario" disabled={paginaActual === paginas}
                  onClick={() => setPagina(actual => Math.min(paginas, actual + 1))}>Siguiente</button>
              </div>
            </div>}
          </div>}
      </div>
    </section>
  )
}
