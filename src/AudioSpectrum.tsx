import {
  createContext, useContext, useEffect, useRef, useState,
  type MutableRefObject, type ReactNode,
} from 'react'

export const BANDAS = [
  { nombre: 'SUB', frecuencia: 60, tipo: 'lowshelf' as BiquadFilterType },
  { nombre: 'GRAVES', frecuencia: 250, tipo: 'peaking' as BiquadFilterType },
  { nombre: 'MEDIOS', frecuencia: 1000, tipo: 'peaking' as BiquadFilterType },
  { nombre: 'AGUDOS', frecuencia: 4000, tipo: 'peaking' as BiquadFilterType },
  { nombre: 'AIRE', frecuencia: 12000, tipo: 'highshelf' as BiquadFilterType },
]

interface AudioSpectrumState {
  analyserRef: MutableRefObject<AnalyserNode | null>
  gains: number[]
  capturing: boolean
  connecting: boolean
  monitorVolume: number
  monitorAvailable: boolean
  monitorActive: boolean
  error: string
  connect: () => Promise<void>
  disconnect: () => void
  setBandGain: (index: number, gain: number) => void
  setMonitorVolume: (volume: number) => void
  resetEqualizer: () => void
  toggleMonitor: () => void
  clearError: () => void
}

const AudioSpectrumContext = createContext<AudioSpectrumState | null>(null)

interface DisplayAudioConstraints extends MediaTrackConstraints {
  suppressLocalAudioPlayback?: boolean
}

export function useAudioSpectrum() {
  const state = useContext(AudioSpectrumContext)
  if (!state) throw new Error('useAudioSpectrum debe usarse dentro de AudioSpectrumProvider.')
  return state
}

export function AudioSpectrumProvider({ children }: { children: ReactNode }) {
  const [gains, setGains] = useState(BANDAS.map(() => 0))
  const [capturing, setCapturing] = useState(false)
  const [connecting, setConnecting] = useState(false)
  const [monitorVolume, setMonitorVolumeState] = useState(1)
  const [monitorAvailable, setMonitorAvailable] = useState(false)
  const [monitorActive, setMonitorActive] = useState(false)
  const [error, setError] = useState('')
  const contextRef = useRef<AudioContext | null>(null)
  const analyserRef = useRef<AnalyserNode | null>(null)
  const filtersRef = useRef<BiquadFilterNode[]>([])
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null)
  const monitorRef = useRef<GainNode | null>(null)
  const streamRef = useRef<MediaStream | null>(null)

  function disconnect() {
    sourceRef.current?.disconnect()
    streamRef.current?.getTracks().forEach(track => track.stop())
    const context = contextRef.current
    if (context && context.state !== 'closed') {
      void context.close().catch(closeError => console.error('No se pudo detener el procesamiento de audio.', closeError))
    }
    sourceRef.current = null
    streamRef.current = null
    contextRef.current = null
    analyserRef.current = null
    filtersRef.current = []
    monitorRef.current = null
    setCapturing(false)
    setMonitorAvailable(false)
    setMonitorActive(false)
  }

  async function connect() {
    if (capturing || connecting) return
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setError('Este navegador no permite capturar el audio de una pestaña. Prueba con Chrome o Edge en una conexión segura.')
      return
    }

    setConnecting(true)
    let capture: MediaStream | null = null
    let context: AudioContext | null = null
    try {
      const audioConstraints: DisplayAudioConstraints = { suppressLocalAudioPlayback: true }
      capture = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: audioConstraints,
      })
      const audioTracks = capture.getAudioTracks()
      capture.getVideoTracks().forEach(track => track.stop())
      if (audioTracks.length === 0) {
        capture.getTracks().forEach(track => track.stop())
        setError('No llegó audio. Elige una pestaña y activa “Compartir audio de la pestaña”.')
        return
      }

      const audioContext = new AudioContext({ latencyHint: 'interactive' })
      context = audioContext
      contextRef.current = audioContext
      await audioContext.resume()
      const source = audioContext.createMediaStreamSource(new MediaStream(audioTracks))
      const filters = BANDAS.map((band, index) => {
        const filter = audioContext.createBiquadFilter()
        filter.type = band.tipo
        filter.frequency.value = band.frecuencia
        filter.Q.value = band.tipo === 'peaking' ? 1.4 : .707
        filter.gain.value = gains[index]
        return filter
      })
      const analyser = audioContext.createAnalyser()
      analyser.fftSize = 2048
      analyser.smoothingTimeConstant = .8
      analyser.minDecibels = -90
      analyser.maxDecibels = -10
      const monitor = audioContext.createGain()
      monitor.gain.value = 0

      let node: AudioNode = source
      for (const filter of filters) {
        node.connect(filter)
        node = filter
      }
      node.connect(analyser)
      analyser.connect(monitor)
      monitor.connect(audioContext.destination)

      sourceRef.current = source
      filtersRef.current = filters
      analyserRef.current = analyser
      monitorRef.current = monitor
      streamRef.current = capture
      audioTracks.forEach(track => track.addEventListener('ended', disconnect, { once: true }))
      setCapturing(true)
      const audioSettings = audioTracks[0].getSettings()
      setMonitorAvailable('suppressLocalAudioPlayback' in audioSettings
        && audioSettings.suppressLocalAudioPlayback === true)
      setMonitorActive(false)
      setError('')
    } catch (captureError) {
      capture?.getTracks().forEach(track => track.stop())
      if (context && context.state !== 'closed') {
        await context.close().catch(closeError => console.error('No se pudo cerrar la captura fallida.', closeError))
      }
      contextRef.current = null
      analyserRef.current = null
      filtersRef.current = []
      sourceRef.current = null
      monitorRef.current = null
      streamRef.current = null
      console.error('No se pudo iniciar la captura de audio.', captureError)
      setError(captureError instanceof Error && captureError.name === 'NotAllowedError'
        ? 'Captura cancelada. Puedes volver a intentarlo cuando quieras.'
        : 'No se pudo iniciar la captura. Verifica los permisos del navegador y vuelve a intentarlo.')
    } finally {
      setConnecting(false)
    }
  }

  function setBandGain(index: number, gain: number) {
    setGains(previous => previous.map((value, i) => i === index ? gain : value))
    const filter = filtersRef.current[index]
    const context = contextRef.current
    if (filter && context) filter.gain.setTargetAtTime(gain, context.currentTime, .02)
  }

  function resetEqualizer() {
    setGains(BANDAS.map(() => 0))
    const context = contextRef.current
    if (context) filtersRef.current.forEach(filter => filter.gain.setTargetAtTime(0, context.currentTime, .02))
  }

  function setMonitorVolume(volume: number) {
    const boundedVolume = Math.max(0, Math.min(2, volume))
    setMonitorVolumeState(boundedVolume)
    const context = contextRef.current
    const monitor = monitorRef.current
    if (monitorActive && context && monitor) {
      monitor.gain.setTargetAtTime(boundedVolume, context.currentTime, .03)
    }
  }

  function toggleMonitor() {
    const context = contextRef.current
    const monitor = monitorRef.current
    if (!context || !monitor || !monitorAvailable) {
      setError('El navegador no puede silenciar el audio original; el monitor se mantiene desactivado para evitar eco.')
      return
    }
    const next = !monitorActive
    monitor.gain.setTargetAtTime(next ? monitorVolume : 0, context.currentTime, .03)
    setMonitorActive(next)
    setError('')
  }

  function clearError() {
    setError('')
  }

  useEffect(() => () => {
    sourceRef.current?.disconnect()
    streamRef.current?.getTracks().forEach(track => track.stop())
    const context = contextRef.current
    if (context && context.state !== 'closed') {
      void context.close().catch(closeError => console.error('No se pudo cerrar el procesamiento de audio.', closeError))
    }
  }, [])

  return (
    <AudioSpectrumContext.Provider value={{
      analyserRef, gains, capturing, connecting, monitorVolume, monitorAvailable, monitorActive, error,
      connect, disconnect, setBandGain, setMonitorVolume, resetEqualizer, toggleMonitor, clearError,
    }}>
      {children}
    </AudioSpectrumContext.Provider>
  )
}

export function EspectroFondo() {
  const { analyserRef } = useAudioSpectrum()
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    const context = canvas?.getContext('2d')
    if (!canvas || !context) {
      console.error('No se pudo inicializar el visualizador global de audio.')
      return
    }

    const resize = () => {
      const scale = Math.min(window.devicePixelRatio || 1, 2)
      canvas.width = Math.max(1, Math.round(window.innerWidth * scale))
      canvas.height = Math.max(1, Math.round(window.innerHeight * scale))
      context.setTransform(scale, 0, 0, scale, 0, 0)
    }
    resize()
    window.addEventListener('resize', resize)

    const data = new Uint8Array(1024)
    let frame = 0
    const draw = (time: number) => {
      const width = window.innerWidth
      const height = window.innerHeight
      context.clearRect(0, 0, width, height)
      context.strokeStyle = 'rgba(25, 255, 117, .08)'
      context.beginPath()
      for (let y = 24; y < height; y += 36) {
        context.moveTo(0, y)
        context.lineTo(width, y)
      }
      context.stroke()

      const analyser = analyserRef.current
      if (analyser) analyser.getByteFrequencyData(data)
      const count = Math.max(32, Math.floor(width / 14))
      const spacing = width / count
      for (let index = 0; index < count; index++) {
        let level: number
        if (analyser) {
          const start = Math.floor(Math.pow(index / count, 2) * data.length)
          const end = Math.max(start + 1, Math.floor(Math.pow((index + 1) / count, 2) * data.length))
          let peak = 0
          for (let bin = start; bin < Math.min(end, data.length); bin++) peak = Math.max(peak, data[bin])
          level = peak / 255
        } else {
          level = .08 + .1 * (Math.sin(time / 900 + index * .4) + 1) / 2
        }
        const barHeight = Math.max(3, level * height * .52)
        const gradient = context.createLinearGradient(0, height - barHeight, 0, height)
        gradient.addColorStop(0, 'rgba(184, 255, 208, .5)')
        gradient.addColorStop(1, 'rgba(25, 255, 117, .2)')
        context.fillStyle = gradient
        context.fillRect(index * spacing + 2, height - barHeight, Math.max(1, spacing - 4), barHeight)
      }
      frame = window.requestAnimationFrame(draw)
    }
    frame = window.requestAnimationFrame(draw)

    return () => {
      window.cancelAnimationFrame(frame)
      window.removeEventListener('resize', resize)
    }
  }, [analyserRef])

  return <div className="app-spectrum-background" aria-hidden="true"><canvas ref={canvasRef} /></div>
}
