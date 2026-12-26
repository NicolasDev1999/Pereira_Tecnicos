import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { collection, doc, onSnapshot, runTransaction, serverTimestamp } from 'firebase/firestore'
import { db } from './firebase'
import { codigoCliente } from './formatos'

interface Cliente {
  id: string
  nombre: string
  telefono: string
  correo: string
  direccion: string
}

const formularioInicial = { nombre: '', telefono: '', correo: '', direccion: '' }

export default function Clientes() {
  const [clientes, setClientes] = useState<Cliente[] | null>(null)
  const [formulario, setFormulario] = useState(formularioInicial)
  const [busqueda, setBusqueda] = useState('')
  const [aviso, setAviso] = useState('')
  const [ocupado, setOcupado] = useState(false)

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

      <div className="panel grid gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">Clientes registrados</h2>
          <input className="campo max-w-sm" aria-label="Buscar clientes" placeholder="Buscar por ID, nombre, teléfono o correo"
            value={busqueda} onChange={e => setBusqueda(e.target.value)} />
        </div>
        {clientes === null ? <p>Cargando clientes…</p> : visibles.length === 0
          ? <p className="text-slate-400">{busqueda ? 'No hay clientes que coincidan.' : 'Aún no hay clientes registrados.'}</p>
          : <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead><tr className="text-slate-400"><th className="py-2">ID cliente</th><th>Nombre</th><th>Teléfono</th><th>Correo</th></tr></thead>
              <tbody>{visibles.map(cliente =>
                <tr key={cliente.id} className="border-t border-slate-700">
                  <td className="py-2 font-mono text-sm">{codigoCliente(cliente.id)}</td>
                  <td>{cliente.nombre}</td>
                  <td>{cliente.telefono}</td>
                  <td>{cliente.correo || '—'}</td>
                </tr>)}
              </tbody>
            </table>
          </div>}
      </div>
    </section>
  )
}
