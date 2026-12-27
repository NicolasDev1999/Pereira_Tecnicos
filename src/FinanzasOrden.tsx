import { useEffect, useState, type FormEvent } from 'react'
import { collection, onSnapshot, orderBy, query, Timestamp } from 'firebase/firestore'
import { db } from './firebase'
import { formatearCOP } from './formatos'

export type TipoPago = 'abono' | 'pago_completo'

interface Abono {
  id: string
  monto: number
  usuarioNombre: string
  creadoEn: Timestamp | Date | null
  tipo?: TipoPago
  editadoPorNombre?: string
}

function fechaHoraTexto(valor: Timestamp | Date | null) {
  if (!valor) return 'Registrando…'
  const fecha = valor instanceof Timestamp ? valor.toDate() : valor
  return new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium', timeStyle: 'short' }).format(fecha)
}

export default function FinanzasOrden({
  ordenId, presupuesto, totalAbonado, ocupado, mostrarPagos, esAdmin,
  onGuardarPresupuesto, onRegistrarAbono, onEditarAbono,
}: {
  ordenId: string
  presupuesto: number | null
  totalAbonado: number
  ocupado: boolean
  mostrarPagos: boolean
  esAdmin: boolean
  onGuardarPresupuesto: (valor: number | null) => Promise<boolean>
  onRegistrarAbono: (monto: number, tipo: TipoPago) => Promise<boolean>
  onEditarAbono: (id: string, monto: number) => Promise<boolean>
}) {
  const [presupuestoTexto, setPresupuestoTexto] = useState(presupuesto === null ? '' : String(presupuesto))
  const [abonoTexto, setAbonoTexto] = useState('')
  const [abonos, setAbonos] = useState<Abono[] | null>(null)
  const [abonoEditando, setAbonoEditando] = useState<{ id: string; monto: string } | null>(null)
  const [aviso, setAviso] = useState('')
  const saldo = presupuesto === null ? null : presupuesto - totalAbonado

  useEffect(() => {
    setPresupuestoTexto(presupuesto === null ? '' : String(presupuesto))
  }, [presupuesto])

  useEffect(() => {
    if (!mostrarPagos) {
      setAbonos(null)
      return
    }
    return onSnapshot(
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
      },
    )
  }, [ordenId, mostrarPagos])

  async function guardarPresupuesto(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    const valor = presupuestoTexto.trim() === '' ? null : Number(presupuestoTexto)
    if (valor !== null && (!Number.isSafeInteger(valor) || valor < 0)) {
      setAviso('El presupuesto debe ser un valor entero de pesos, igual o mayor que cero.')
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
    if (await onRegistrarAbono(monto, 'abono')) setAbonoTexto('')
  }

  async function marcarPagoCompleto() {
    if (presupuesto === null) {
      setAviso('Registra primero el presupuesto total de la orden.')
      return
    }
    const restante = presupuesto - totalAbonado
    if (!Number.isSafeInteger(restante) || restante <= 0) {
      setAviso('El saldo debe ser un valor entero de pesos y mayor que cero.')
      return
    }
    setAviso('')
    await onRegistrarAbono(restante, 'pago_completo')
  }
  async function guardarEdicionAbono(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    if (!abonoEditando || !esAdmin) return
    const monto = Number(abonoEditando.monto)
    if (!Number.isSafeInteger(monto) || monto <= 0) {
      setAviso('El monto corregido debe ser un valor entero mayor que cero.')
      return
    }
    setAviso('')
    if (await onEditarAbono(abonoEditando.id, monto)) setAbonoEditando(null)
  }
  const pagadoCompleto = presupuesto !== null && totalAbonado >= presupuesto

  return (
    <section className="grid gap-4 rounded-xl border border-white/10 bg-black/15 p-4" aria-live="polite">
      <div>
        <p className="eyebrow">Presupuesto y pagos</p>
        {mostrarPagos
          ? <div className="mt-2 grid gap-2 text-sm sm:grid-cols-3">
            <p><strong>Presupuesto:</strong><br />{presupuesto === null ? 'Pendiente' : formatearCOP(presupuesto)}</p>
            <p><strong>Total abonado:</strong><br />{formatearCOP(totalAbonado)}</p>
            {saldo !== null && <p>
              <strong>{saldo >= 0 ? 'Saldo pendiente:' : 'Excedente abonado:'}</strong><br />
              {formatearCOP(Math.abs(saldo))}
            </p>}
          </div>
          : <p className="mt-2 text-sm"><strong>Estimado:</strong> {presupuesto === null ? 'Pendiente' : formatearCOP(presupuesto)}</p>}
      </div>

      <form onSubmit={guardarPresupuesto} className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
        <label className="text-sm">{mostrarPagos ? 'Editar presupuesto (COP)' : 'Editar estimado (COP)'}
          <input className="campo mt-1" type="number" min="0" step="1"
            value={presupuestoTexto} onChange={evento => setPresupuestoTexto(evento.target.value)}
            placeholder="Dejar vacío si está pendiente" />
        </label>
        <button type="submit" className="boton-secundario" disabled={ocupado}>
          {mostrarPagos ? 'Guardar presupuesto' : 'Guardar estimado'}
        </button>
      </form>

      {mostrarPagos && <form onSubmit={registrarAbono} className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
        <label className="text-sm">Registrar abono parcial (COP, pesos enteros)
          <input className="campo mt-1" type="number" min="1" step="1" required
            value={abonoTexto} onChange={evento => setAbonoTexto(evento.target.value)}
            placeholder="Ej.: 50000" />
        </label>
        <button type="submit" className="boton-secundario" disabled={ocupado || !abonoTexto}>
          {ocupado ? 'Guardando…' : 'Registrar abono'}
        </button>
      </form>}

      {mostrarPagos && <label className="flex items-start gap-3 rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 text-sm">
        <input type="checkbox" className="mt-1 accent-emerald-400"
          checked={pagadoCompleto}
          disabled={ocupado || presupuesto === null || pagadoCompleto}
          onChange={evento => {
            if (evento.target.checked) void marcarPagoCompleto()
          }} />
        <span>
          <strong>Marcar como pago completo</strong>
          <span className="mt-1 block text-stone-400">
            {presupuesto === null
              ? 'Define el presupuesto para habilitar esta opción.'
              : pagadoCompleto
                ? 'El total abonado ya cubre el presupuesto.'
                : `Al confirmar, se registrará el saldo restante de ${formatearCOP(Math.max(0, saldo ?? 0))} como pago completo.`}
          </span>
        </span>
      </label>}

      {aviso && <p role="status" className="text-sm text-amber-300">{aviso}</p>}

      {mostrarPagos && <div className="border-t border-white/10 pt-3">
        <h3 className="text-sm font-semibold">Historial de abonos</h3>
        {abonos === null
          ? <p className="mt-2 text-sm text-stone-400">Cargando abonos…</p>
          : abonos.length === 0
            ? <p className="mt-2 text-sm text-stone-400">Aún no se registran abonos.</p>
            : <ol className="mt-2 grid gap-2">
              {abonos.map(abono =>
                <li key={abono.id} className="flex flex-wrap justify-between gap-2 border-l-2 border-emerald-500/50 pl-3 text-sm">
                  {abonoEditando?.id === abono.id
                    ? <form onSubmit={guardarEdicionAbono} className="flex flex-wrap items-end gap-2">
                      <label>Monto corregido (COP)
                        <input className="campo mt-1" type="number" min="1" step="1" required
                          value={abonoEditando.monto}
                          onChange={evento => setAbonoEditando({ ...abonoEditando, monto: evento.target.value })} />
                      </label>
                      <button className="boton-secundario" disabled={ocupado}>Guardar</button>
                      <button type="button" className="text-sm underline" disabled={ocupado}
                        onClick={() => setAbonoEditando(null)}>Cancelar</button>
                    </form>
                    : <div>
                      <span>{abono.tipo === 'pago_completo' ? 'Pago completo' : 'Abono'} · {formatearCOP(abono.monto)} · {abono.usuarioNombre}</span>
                      {abono.editadoPorNombre && <p className="mt-1 text-xs text-amber-300">Corregido por {abono.editadoPorNombre}</p>}
                      {esAdmin && <button type="button" className="ml-2 text-xs text-orange-300 underline"
                        disabled={ocupado}
                        onClick={() => setAbonoEditando({ id: abono.id, monto: String(abono.monto) })}>
                        Editar pago
                      </button>}
                    </div>}
                  {!abonoEditando || abonoEditando.id !== abono.id
                    ? <time className="text-stone-400">{fechaHoraTexto(abono.creadoEn)}</time>
                    : null}
                </li>)}
            </ol>}
      </div>}
    </section>
  )
}
