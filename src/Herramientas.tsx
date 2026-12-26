import { useState, type FormEvent } from 'react'
import { BANDAS, useAudioSpectrum } from './AudioSpectrum'

type PestañaHerramientas = 'youtube' | 'ecualizador'

export default function Herramientas() {
  const [pestaña, setPestaña] = useState<PestañaHerramientas>('youtube')
  const {
    gains, capturing, connecting, monitorVolume, monitorAvailable, monitorActive, error,
    connect, disconnect, setBandGain, setMonitorVolume, resetEqualizer, toggleMonitor, clearError,
  } = useAudioSpectrum()

  function cambiarGanancia(indice: number, valor: number) {
    setBandGain(indice, valor)
  }

  function restablecerEcualizador() {
    resetEqualizer()
  }

  function cambiarPestaña(nueva: PestañaHerramientas) {
    setPestaña(nueva)
    clearError()
  }

  function buscarYoutube(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    const datos = new FormData(evento.currentTarget)
    const consulta = String(datos.get('search_query') ?? '').trim()
    if (!consulta) return
    const url = new URL('https://www.youtube.com/results')
    url.searchParams.set('search_query', consulta)
    window.open(url.toString(), '_blank', 'noopener,noreferrer')
  }

  return (
    <section className="herramientas-audio">
      <div className="herramientas-contenido">
        <header className="panel herramientas-panel">
          <p className="eyebrow">Laboratorio de sonido</p>
          <h1 className="mt-2 text-3xl font-bold">Audio y YouTube</h1>
          <p className="mt-2 text-sm text-stone-300">Busca pistas de prueba o analiza y ecualiza el audio compartido desde otra pestaña.</p>
        </header>

        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Herramientas de audio">
          <button type="button" role="tab" aria-selected={pestaña === 'youtube'}
            aria-controls="panel-youtube" className="boton--filtro"
            onClick={() => cambiarPestaña('youtube')}>Buscador de YouTube</button>
          <button type="button" role="tab" aria-selected={pestaña === 'ecualizador'}
            aria-controls="panel-ecualizador" className="boton--filtro"
            onClick={() => cambiarPestaña('ecualizador')}>Espectro y ecualizador</button>
        </div>

        {pestaña === 'youtube'
          ? <section id="panel-youtube" role="tabpanel" className="panel herramientas-panel grid gap-4">
            <div>
              <p className="eyebrow">Pruebas de audio</p>
              <h2 className="mt-1 text-xl font-semibold">Buscar en YouTube</h2>
              <p className="mt-1 text-sm text-stone-300">Encuentra barridos de frecuencia, tonos de referencia y pruebas estéreo.</p>
            </div>
            <form onSubmit={buscarYoutube} className="grid gap-3 sm:grid-cols-[1fr_auto]">
              <label htmlFor="consulta-youtube" className="sr-only">Buscar videos en YouTube</label>
              <input id="consulta-youtube" className="campo mt-0" type="search" name="search_query"
                defaultValue="prueba de audio" placeholder="Ej. prueba de canales estéreo" required />
              <button type="submit" className="boton">Buscar en YouTube</button>
            </form>
          </section>
          : <section id="panel-ecualizador" role="tabpanel" className="grid gap-4">
            <div className="panel herramientas-panel grid gap-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="eyebrow">Análisis en tiempo real</p>
                  <h2 className="mt-1 text-xl font-semibold">Espectro FFT</h2>
                </div>
                <span className={`badge ${capturing ? 'badge--green' : 'badge--muted'}`}>
                  {capturing ? 'Audio conectado' : connecting ? 'Conectando audio…' : 'Esperando audio'}
                </span>
              </div>
              <p className="text-sm text-stone-300">El espectro queda como fondo desenfocado en toda la aplicación. Para analizar una señal, comparte una pestaña con audio habilitado.</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="boton" disabled={capturing || connecting} onClick={() => void connect()}>
                  {connecting ? 'Conectando…' : 'Conectar audio de una pestaña'}
                </button>
                <button type="button" className="boton-secundario" disabled={!capturing} onClick={disconnect}>
                  Desconectar
                </button>
                <button type="button" className="boton-secundario"
                  disabled={!capturing || !monitorAvailable} aria-pressed={monitorActive} onClick={toggleMonitor}>
                  {monitorActive ? 'Silenciar monitor' : 'Escuchar audio ecualizado'}
                </button>
              </div>
              <label className="grid max-w-xl gap-2 text-sm">
                <span className="flex justify-between gap-3">
                  <span>Volumen de escucha</span>
                  <span>{Math.round(monitorVolume * 100)}%</span>
                </span>
                <input className="campo-range" type="range" min="0" max="200" step="5"
                  value={Math.round(monitorVolume * 100)} disabled={!capturing || !monitorAvailable}
                  aria-label="Volumen de escucha ecualizada"
                  onChange={evento => setMonitorVolume(Number(evento.target.value) / 100)} />
                <span className="text-xs text-stone-400">Hasta 200% para compensar señales de entrada bajas.</span>
              </label>
              {error && <p role="status" className="text-sm text-amber-300">{error}</p>}
              <p className="text-xs text-stone-400">En el selector del navegador, elige una pestaña y activa “Compartir audio de la pestaña”. El monitor solo se habilita si el navegador puede silenciar el audio original y evitar eco.</p>
            </div>

            <div className="panel herramientas-panel grid gap-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="eyebrow">Filtros biquad</p>
                  <h2 className="mt-1 text-xl font-semibold">Ecualizador de cinco bandas</h2>
                </div>
                <button type="button" className="boton-secundario" onClick={restablecerEcualizador}>Restablecer</button>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                {BANDAS.map((banda, indice) =>
                  <label key={banda.nombre} className="herramientas-banda">
                    <span className="flex justify-between gap-2 text-sm font-semibold">
                      <span>{banda.nombre}</span>
                      <span>{gains[indice] > 0 ? '+' : ''}{gains[indice].toFixed(1)} dB</span>
                    </span>
                    <span className="mt-1 block text-xs text-stone-400">{banda.frecuencia >= 1000 ? `${banda.frecuencia / 1000} kHz` : `${banda.frecuencia} Hz`}</span>
                    <input className="campo-range" type="range" min="-12" max="12" step="0.5"
                      value={gains[indice]} aria-label={`${banda.nombre} ${banda.frecuencia} Hz`}
                      onChange={evento => cambiarGanancia(indice, Number(evento.target.value))} />
                  </label>)}
              </div>
            </div>
          </section>}
        <p className="text-center text-xs text-stone-400">El visualizador se mantiene detrás del contenido y anima el espectro cuando no hay audio conectado.</p>
      </div>
    </section>
  )
}
