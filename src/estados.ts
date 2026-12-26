export type EstadoOrden =
  | 'recibido'
  | 'diagnostico'
  | 'reparacion'
  | 'esperando_repuesto'
  | 'listo'
  | 'no_reparable'
  | 'entregado'

export const ETIQUETAS_ESTADO: Record<EstadoOrden, string> = {
  recibido: 'Recibido',
  diagnostico: 'En diagnóstico',
  reparacion: 'En reparación',
  esperando_repuesto: 'Repuesto pendiente',
  listo: 'Listo para entrega',
  no_reparable: 'No reparable',
  entregado: 'Entregado',
}

export const CLASES_ESTADO: Record<EstadoOrden, string> = {
  recibido: 'badge--neutral',
  diagnostico: 'badge--orange',
  reparacion: 'badge--orange',
  esperando_repuesto: 'badge--yellow',
  listo: 'badge--green',
  no_reparable: 'badge--red',
  entregado: 'badge--muted',
}

export const PASOS_FLUJO: EstadoOrden[] = [
  'recibido',
  'diagnostico',
  'reparacion',
  'listo',
  'entregado',
]
