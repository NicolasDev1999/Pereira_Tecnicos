import { useEffect, useState, type FormEvent } from 'react'
import { collection, onSnapshot, orderBy, query, Timestamp } from 'firebase/firestore'
import { db } from './firebase'

interface Abono {
  id: string
  monto: number
  usuarioNombre: string
  creadoEn: Timestamp | Date | null
}

const formatoCOP = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 })

function fechaHoraTexto(valor: Timestamp | Date | null) {
  if (!valor) return 'Registrando…'
  const fecha = valor instanceof Timestamp ? valor.toDate() : valor
  return new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium', timeStyle: 'short' }).format(fecha)
}

export default function FinanzasOrden({
  ordenId, presupuesto, totalAbonado, ocupado, onGuardarPresupuesto, onRegistrarAbono,
}: {
  ordenId: string
  presupuesto: number | null
  totalAbonado: number
  ocupado: boolean
  onGuardarPresupuesto: (valor: number | null) => Promise<boolean>
  onRegistrarAbono: (monto: number) => Promise<boolean>
}) {
  const [presupuestoTexto, setPresupuestoTexto] = useState(presupuesto === null ? '' : String(presupuesto))
  const [abonoTexto, setAbonoTexto] = useState('')
  const [abonos, setAbonos] = useState<Abono[] | null>(null)
  const [aviso, setAviso] = useState('')
  const saldo = presupuesto === null ? null : presupuesto - totalAbonado

  useEffect(() => {
    setPresupuestoTexto(presupuesto === null ? '' : String(presupuesto))
  }, [presupuesto])

  useEffect(() => onSnapshot(
    query(collection(db, 'repairOrders', ordenId, 'payments'), orderBy('creadoEn', 'desc')),
    snapshot => {
      setAbonos(snapshot.docs.map(documento => ({
        id: documento.id,
        ...documento.data({ serverTimestamps: 'estimate' }),
      } as Abono)))
      setAviso('')
    },
    error => {
      console.error(`No se pudo cargar el historial de abonos de la orden ${ordenId}.`, error)
      setAbonos([])
      setAviso('No se pudo cargar el historial de abonos. Verifica las reglas de Firestore.')
    }), [ordenId])

  async function guardarPresupuesto(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    const valor = presupuestoTexto.trim() === '' ? null : Number(presupuestoTexto)
    if (valor !== null && (!Number.isFinite(valor) || valor < 0)) {
      setAviso('El presupuesto debe ser un valor igual o mayor que cero.')
      return
    }
    if (valor !== null && valor < totalAbonado) {
      setAviso('El presupuesto no puede ser menor que el total ya abonado.')
      return
    }
    setAviso('')
    await onGuardarPresupuesto(valor)
  }

  async function registrarAbono(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    const monto = Number(abonoTexto)
    if (!Number.isSafeInteger(monto) || monto <= 0) {
      setAviso('Ingresa un abono mayor que cero, en pesos enteros.')
      return
    }
    if (saldo !== null && monto > saldo) {
      setAviso('El abono no puede superar el saldo pendiente.')
      return
    }
    setAviso('')
    if (await onRegistrarAbono(monto)) setAbonoTexto('')
  }

  return (
    <section className="grid gap-4 rounded-xl border border-white/10 bg-black/15 p-4" aria-live="polite">
      <div>
        <p className="eyebrow">Presupuesto y pagos</p>
        <div className="mt-2 grid gap-2 text-sm sm:grid-cols-3">
          <p><strong>Presupuesto:</strong><br />{presupuesto === null ? 'Pendiente' : formatoCOP.format(presupuesto)}</p>
          <p><strong>Total abonado:</strong><br />{formatoCOP.format(totalAbonado)}</p>
          {saldo !== null && <p>
            <strong>{saldo >= 0 ? 'Saldo pendiente:' : 'Excedente abonado:'}</strong><br />
            {formatoCOP.format(Math.abs(saldo))}
          </p>}
        </div>
      </div>

      <form onSubmit={guardarPresupuesto} className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
        <label className="text-sm">Editar presupuesto (COP)
          <input className="campo mt-1" type="number" min="0" step="0.01"
            value={presupuestoTexto} onChange={evento => setPresupuestoTexto(evento.target.value)}
            placeholder="Dejar vacío si está pendiente" />
        </label>
        <button type="submit" className="boton-secundario" disabled={ocupado}>
          Guardar presupuesto
        </button>
      </form>

      <form onSubmit={registrarAbono} className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
        <label className="text-sm">Registrar nuevo abono (COP, pesos enteros)
          <input className="campo mt-1" type="number" min="1" step="1" required
            value={abonoTexto} onChange={evento => setAbonoTexto(evento.target.value)}
            placeholder="Ej.: 50000" />
        </label>
        <button type="submit" className="boton-secundario" disabled={ocupado || !abonoTexto}>
          {ocupado ? 'Guardando…' : 'Registrar abono'}
        </button>
      </form>

      {aviso && <p role="status" className="text-sm text-amber-300">{aviso}</p>}

      <div className="border-t border-white/10 pt-3">
        <h3 className="text-sm font-semibold">Historial de abonos</h3>
        {abonos === null
          ? <p className="mt-2 text-sm text-stone-400">Cargando abonos…</p>
          : abonos.length === 0
            ? <p className="mt-2 text-sm text-stone-400">Aún no se registran abonos.</p>
            : <ol className="mt-2 grid gap-2">
              {abonos.map(abono =>
                <li key={abono.id} className="flex flex-wrap justify-between gap-2 border-l-2 border-emerald-500/50 pl-3 text-sm">
                  <span>{formatoCOP.format(abono.monto)} · {abono.usuarioNombre}</span>
                  <time className="text-stone-400">{fechaHoraTexto(abono.creadoEn)}</time>
                </li>)}
            </ol>}
      </div>
    </section>
  )
}
