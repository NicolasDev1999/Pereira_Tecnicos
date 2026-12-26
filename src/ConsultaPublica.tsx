import { useEffect, useState, type FormEvent } from 'react'
import { doc, getDoc, Timestamp } from 'firebase/firestore'
import { useSearchParams } from 'react-router-dom'
import { db } from './firebase'
import FlujoOrden from './FlujoOrden'
import { CLASES_ESTADO, ETIQUETAS_ESTADO, type EstadoOrden } from './estados'

interface Seguimiento {
  numero: string
  equipo: string
  estado: EstadoOrden
  fechaEstimada: Timestamp | null
  actualizadoEn: Timestamp
}

function fechaTexto(fecha: Timestamp | null) {
  return fecha
    ? new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium' }).format(fecha.toDate())
    : 'No definida'
}

export default function ConsultaPublica() {
  const [searchParams] = useSearchParams()
  const codigoInicial = searchParams.get('codigo') ?? ''
  const [codigo, setCodigo] = useState(codigoInicial)
  const [seguimiento, setSeguimiento] = useState<Seguimiento | null>(null)
  const [aviso, setAviso] = useState('')
  const [cargando, setCargando] = useState(false)

  async function buscar(valor: string) {
    const codigoCompacto = valor.replace(/[^a-z0-9]/gi, '').toUpperCase()
    const codigoNuevoValido = /^TP[23456789ABCDEFGHJKMNPQRSTVWXYZ]{12}$/.test(codigoCompacto)
    const codigoNormalizado = codigoNuevoValido
      ? `TP-${codigoCompacto.slice(2, 6)}-${codigoCompacto.slice(6, 10)}-${codigoCompacto.slice(10, 14)}`
      : codigoCompacto
    setCodigo(valor)
    setAviso('')
    setSeguimiento(null)
    if (!/^[A-F0-9]{32}$/.test(codigoNormalizado)
      && !/^TP-[23456789ABCDEFGHJKMNPQRSTVWXYZ]{4}-[23456789ABCDEFGHJKMNPQRSTVWXYZ]{4}-[23456789ABCDEFGHJKMNPQRSTVWXYZ]{4}$/.test(codigoNormalizado)) {
      setAviso('Ingresa el código corto que aparece en tu comprobante, por ejemplo TP-7K3M-9V2R-5W8X.')
      return
    }

    setCargando(true)
    try {
      const snapshot = await getDoc(doc(db, 'publicOrderStatus', codigoNormalizado))
      if (!snapshot.exists()) {
        setAviso('No encontramos ese código. Revisa el comprobante e inténtalo de nuevo.')
        return
      }
      setSeguimiento(snapshot.data() as Seguimiento)
    } catch (error) {
      console.error('No se pudo consultar el estado público de la orden.', error)
      setAviso('No se pudo consultar el estado. Inténtalo de nuevo más tarde.')
    } finally {
      setCargando(false)
    }
  }

  useEffect(() => {
    if (codigoInicial) void buscar(codigoInicial)
  }, [codigoInicial])

  function enviar(ev: FormEvent) {
    ev.preventDefault()
    void buscar(codigo)
  }

  return (
    <main className="mx-auto grid min-h-screen max-w-xl content-center gap-5 p-4">
      <header>
        <p className="eyebrow">Técnicos Pereira</p>
        <h1 className="mt-2 text-3xl font-bold">Consulta tu reparación</h1>
        <p className="mt-2 text-stone-400">Ingresa el código privado que aparece en el comprobante. No necesitas crear una cuenta.</p>
      </header>

      <form onSubmit={enviar} className="panel grid gap-3">
        <label>Código de seguimiento
          <input className="campo font-mono uppercase" required minLength={14} maxLength={36}
            autoComplete="off" value={codigo} onChange={e => setCodigo(e.target.value)}
            placeholder="Ej.: TP-7K3M-9V2R-5W8X" />
        </label>
        <button className="boton" disabled={cargando}>
          {cargando ? 'Consultando…' : 'Consultar estado'}
        </button>
      </form>

      {aviso && <p role="alert" className="text-amber-300">{aviso}</p>}

      {seguimiento && <section className="panel grid gap-4" aria-live="polite">
        <div>
          <p className="text-sm text-stone-400">Recibo {seguimiento.numero}</p>
          <h2 className="mt-1 text-xl font-semibold">{seguimiento.equipo}</h2>
        </div>
        <p><span className={`badge ${CLASES_ESTADO[seguimiento.estado]}`}>{ETIQUETAS_ESTADO[seguimiento.estado]}</span></p>
        <FlujoOrden estado={seguimiento.estado} />
        <p>
          {seguimiento.estado === 'listo'
            ? 'Tu equipo está listo para recoger.'
            : seguimiento.estado === 'entregado'
              ? 'Este equipo ya fue entregado.'
              : seguimiento.estado === 'no_reparable'
                ? 'El técnico determinó que no hay una reparación viable. Comunícate con el taller para coordinar la devolución.'
                : seguimiento.estado === 'esperando_repuesto'
                  ? 'El taller está gestionando un repuesto necesario para continuar con la reparación.'
                  : 'El taller sigue trabajando en tu equipo. Consulta de nuevo más tarde.'}
        </p>
        {seguimiento.fechaEstimada && <p className="text-sm text-stone-400">Fecha estimada: {fechaTexto(seguimiento.fechaEstimada)}</p>}
      </section>}

      <p className="text-xs text-stone-500">Por seguridad, esta consulta solo muestra el equipo y su estado; no muestra datos de contacto ni notas del taller.</p>
    </main>
  )
}
