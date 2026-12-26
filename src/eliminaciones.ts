import {
  collection, doc, getDoc, getDocs, query, serverTimestamp, where, writeBatch,
  type DocumentReference,
} from 'firebase/firestore'
import { db } from './firebase'

const MAX_OPERACIONES_POR_LOTE = 450

async function eliminarReferencias(referencias: DocumentReference[]) {
  const unicas = [...new Map(referencias.map(referencia => [referencia.path, referencia])).values()]
  for (let inicio = 0; inicio < unicas.length; inicio += MAX_OPERACIONES_POR_LOTE) {
    const lote = writeBatch(db)
    unicas.slice(inicio, inicio + MAX_OPERACIONES_POR_LOTE).forEach(referencia => lote.delete(referencia))
    await lote.commit()
  }
}

export async function eliminarCliente(cliente: { id: string; telefono: string; telefonoClave?: string }) {
  const ordenes = await getDocs(query(collection(db, 'repairOrders'), where('clienteId', '==', cliente.id)))
  if (!ordenes.empty) {
    throw new Error('Este cliente tiene órdenes. Elimina primero sus órdenes para poder borrar el cliente.')
  }

  const telefonoClave = cliente.telefonoClave ?? cliente.telefono.replace(/\D/g, '')
  const claveRef = doc(db, 'customerKeys', telefonoClave)
  const clave = await getDoc(claveRef)
  if (clave.exists() && clave.data().customerId !== cliente.id) {
    throw new Error('La clave telefónica pertenece a otro cliente; no se borró ningún dato.')
  }

  const lote = writeBatch(db)
  lote.delete(doc(db, 'customers', cliente.id))
  if (clave.exists()) lote.delete(claveRef)
  await lote.commit()
}

export async function eliminarOrden(orden: {
  id: string
  codigoSeguimiento?: string
  tecnicoId?: string | null
}) {
  const historiaRef = collection(db, 'repairOrders', orden.id, 'history')
  const [historial, custodia, pagos, alertas, tecnicos] = await Promise.all([
    getDocs(historiaRef),
    getDocs(collection(db, 'repairOrders', orden.id, 'custody')),
    getDocs(collection(db, 'repairOrders', orden.id, 'payments')),
    getDocs(query(collection(db, 'adminNotifications'), where('orderId', '==', orden.id))),
    getDocs(query(collection(db, 'users'), where('rol', '==', 'tecnico'))),
  ])
  const usuariosTecnicos = new Set<string>()
  if (orden.tecnicoId) usuariosTecnicos.add(orden.tecnicoId)
  tecnicos.forEach(tecnico => usuariosTecnicos.add(tecnico.id))
  historial.forEach(documento => {
    const usuarioId = documento.data().usuarioId
    if (typeof usuarioId === 'string') usuariosTecnicos.add(usuarioId)
  })

  const entradasTecnicas = await Promise.all([...usuariosTecnicos].map(usuarioId =>
    getDoc(doc(db, 'users', usuarioId, 'technicianEntries', orden.id))))
  const relacionadas: DocumentReference[] = [
    ...historial.docs.map(documento => documento.ref),
    ...custodia.docs.map(documento => documento.ref),
    ...pagos.docs.map(documento => documento.ref),
    ...alertas.docs.map(documento => documento.ref),
    ...entradasTecnicas.filter(documento => documento.exists()).map(documento => documento.ref),
  ]
  if (orden.codigoSeguimiento) relacionadas.push(doc(db, 'publicOrderStatus', orden.codigoSeguimiento))

  await eliminarReferencias(relacionadas)
  await eliminarReferencias([doc(db, 'repairOrders', orden.id)])
}

export async function eliminarUsuario(uid: string) {
  const [entradas, mensajes, ordenesAsignadas, estadoLectura] = await Promise.all([
    getDocs(collection(db, 'users', uid, 'technicianEntries')),
    getDocs(query(collection(db, 'employeeChatMessages'), where('senderId', '==', uid))),
    getDocs(query(collection(db, 'repairOrders'), where('tecnicoId', '==', uid))),
    getDoc(doc(db, 'employeeChatReadStates', uid)),
  ])

  for (let inicio = 0; inicio < ordenesAsignadas.size; inicio += MAX_OPERACIONES_POR_LOTE) {
    const lote = writeBatch(db)
    ordenesAsignadas.docs.slice(inicio, inicio + MAX_OPERACIONES_POR_LOTE).forEach(orden => {
      lote.update(orden.ref, {
        tecnicoId: null,
        tecnicoNombre: null,
        equipoRecibidoPorId: null,
        equipoRecibidoPorNombre: null,
        equipoRecibidoEn: null,
        actualizadoEn: serverTimestamp(),
      })
    })
    await lote.commit()
  }

  const relacionadas: DocumentReference[] = [
    ...entradas.docs.map(documento => documento.ref),
    ...mensajes.docs.map(documento => documento.ref),
  ]
  if (estadoLectura.exists()) relacionadas.push(estadoLectura.ref)
  await eliminarReferencias(relacionadas)
  await eliminarReferencias([doc(db, 'users', uid)])
}
