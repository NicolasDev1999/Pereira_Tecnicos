import { useEffect, useState, type FormEvent } from 'react'
import { doc, getDoc, Timestamp } from 'firebase/firestore'
import { useSearchParams } from 'react-router-dom'
import { db } from './firebase'

type Estado = 'recibido' | 'diagnostico' | 'reparacion' | 'esperando_repuesto' | 'listo' | 'entregado'

interface Seguimiento {
  numero: string
  equipo: string
  estado: Estado
  fechaEstimada: Timestamp | null
  actualizadoEn: Timestamp
}

const etiquetasEstado: Record<Estado, string> = {
  recibido: 'Recibido',
  diagnostico: 'En diagnóstico',
  reparacion: 'En reparación',
  esperando_repuesto: 'Esperando repuesto',
  listo: 'Listo para recoger',
  entregado: 'Entregado',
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
    const codigoNormalizado = valor.replace(/[^a-f0-9]/gi, '').toUpperCase()
    setCodigo(valor)
    setAviso('')
    setSeguimiento(null)
    if (!/^[A-F0-9]{32}$/.test(codigoNormalizado)) {
      setAviso('Ingresa el código de seguimiento de 32 caracteres que aparece en tu comprobante.')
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
        <p className="text-sm uppercase tracking-wide text-cyan-300">Taller de audio</p>
        <h1 className="mt-2 text-3xl font-semibold">Consulta tu reparación</h1>
        <p className="mt-2 text-slate-400">Ingresa el código privado que aparece en el comprobante. No necesitas crear una cuenta.</p>
      </header>

      <form onSubmit={enviar} className="panel grid gap-3">
        <label>Código de seguimiento
          <input className="campo font-mono uppercase" required minLength={32} maxLength={36}
            autoComplete="off" value={codigo} onChange={e => setCodigo(e.target.value)}
            placeholder="Ej.: 4A81C7..." />
        </label>
        <button className="boton" disabled={cargando}>
          {cargando ? 'Consultando…' : 'Consultar estado'}
        </button>
      </form>

      {aviso && <p role="alert" className="text-amber-300">{aviso}</p>}

      {seguimiento && <section className="panel grid gap-4" aria-live="polite">
        <div>
          <p className="text-sm text-slate-400">Recibo {seguimiento.numero}</p>
          <h2 className="mt-1 text-xl font-semibold">{seguimiento.equipo}</h2>
        </div>
        <p className="rounded border border-cyan-700 px-4 py-3 text-lg text-cyan-200">
          Estado: <strong>{etiquetasEstado[seguimiento.estado]}</strong>
        </p>
        <p>
          {seguimiento.estado === 'listo'
            ? 'Tu equipo está listo para recoger.'
            : seguimiento.estado === 'entregado'
              ? 'Este equipo ya fue entregado.'
              : 'El taller sigue trabajando en tu equipo. Consulta de nuevo más tarde.'}
        </p>
        {seguimiento.fechaEstimada && <p className="text-sm text-slate-400">Fecha estimada: {fechaTexto(seguimiento.fechaEstimada)}</p>}
      </section>}

      <p className="text-xs text-slate-500">Por seguridad, esta consulta solo muestra el equipo y su estado; no muestra datos de contacto ni notas del taller.</p>
    </main>
  )
}
