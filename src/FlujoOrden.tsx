import { ETIQUETAS_ESTADO, PASOS_FLUJO, type EstadoOrden } from './estados'

export default function FlujoOrden({ estado }: { estado: EstadoOrden }) {
  if (estado === 'no_reparable') {
    return (
      <p className="estado-fallo" role="status">
        No se encontró una reparación viable. Recepción debe coordinar la devolución del equipo.
      </p>
    )
  }

  const pasoActual = estado === 'esperando_repuesto' ? 2 : PASOS_FLUJO.indexOf(estado)

  return (
    <div className="flujo-contenedor">
      <ol className="flujo" aria-label={`Progreso de la orden: ${ETIQUETAS_ESTADO[estado]}`}>
        {PASOS_FLUJO.map((paso, indice) => (
          <li
            key={paso}
            className={`flujo-paso${indice < pasoActual ? ' completado' : ''}${indice === pasoActual ? ' actual' : ''}`}
            aria-current={indice === pasoActual ? 'step' : undefined}
          >
            <span className="flujo-nodo" aria-hidden="true" />
            <span>{paso === 'listo' ? 'Listo' : paso === 'diagnostico' ? 'Diagnóstico' : ETIQUETAS_ESTADO[paso]}</span>
          </li>
        ))}
      </ol>
      {estado === 'esperando_repuesto' && (
        <p className="mt-2 text-sm text-amber-200">El trabajo está detenido mientras se consigue el repuesto.</p>
      )}
    </div>
  )
}
