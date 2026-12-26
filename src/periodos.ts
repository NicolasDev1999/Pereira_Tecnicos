export type Periodo = 'dia' | 'semana' | 'mes'

export interface RangoPeriodo {
  inicio: Date
  fin: Date
}

export function obtenerRangoPeriodo(periodo: Periodo, referencia: Date): RangoPeriodo {
  const inicio = new Date(referencia)
  inicio.setHours(0, 0, 0, 0)

  if (periodo === 'semana') {
    inicio.setDate(inicio.getDate() - ((inicio.getDay() + 6) % 7))
  } else if (periodo === 'mes') {
    inicio.setDate(1)
  }

  const fin = new Date(inicio)
  if (periodo === 'dia') fin.setDate(fin.getDate() + 1)
  else if (periodo === 'semana') fin.setDate(fin.getDate() + 7)
  else fin.setMonth(fin.getMonth() + 1)
  return { inicio, fin }
}

export function desplazarPeriodo(periodo: Periodo, referencia: Date, cantidad: number) {
  const { inicio } = obtenerRangoPeriodo(periodo, referencia)
  if (periodo === 'dia') inicio.setDate(inicio.getDate() + cantidad)
  else if (periodo === 'semana') inicio.setDate(inicio.getDate() + 7 * cantidad)
  else inicio.setMonth(inicio.getMonth() + cantidad)
  return inicio
}

export function etiquetaPeriodo(periodo: Periodo, referencia: Date) {
  const { inicio, fin } = obtenerRangoPeriodo(periodo, referencia)
  const fechaLarga = new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium' })
  if (periodo === 'dia') return fechaLarga.format(inicio)
  if (periodo === 'mes') {
    return new Intl.DateTimeFormat('es-CO', { month: 'long', year: 'numeric' }).format(inicio)
  }
  const ultimoDia = new Date(fin)
  ultimoDia.setDate(ultimoDia.getDate() - 1)
  return `${fechaLarga.format(inicio)} – ${fechaLarga.format(ultimoDia)}`
}

export function fechaComoDate(valor: Date | { toDate(): Date } | null | undefined) {
  if (!valor) return null
  return valor instanceof Date ? valor : valor.toDate()
}

export function claveDia(fecha: Date) {
  return `${fecha.getFullYear()}-${String(fecha.getMonth() + 1).padStart(2, '0')}-${String(fecha.getDate()).padStart(2, '0')}`
}

export function etiquetaDia(fecha: Date) {
  return new Intl.DateTimeFormat('es-CO', { dateStyle: 'full' }).format(fecha)
}
