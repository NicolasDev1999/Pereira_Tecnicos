export function codigoCliente(id: string) {
  return `CLI-${id.toUpperCase()}`
}

export function codigoCortoOrden(numero: string) {
  const partes = /^REP-(\d{4})-(\d+)$/.exec(numero)
  return partes ? `${partes[1].slice(-2)}-${partes[2]}` : numero
}

export function formatearTelefono(telefono: string) {
  const digitos = telefono.replace(/\D/g, '')
  if (digitos.length === 12 && digitos.startsWith('57')) {
    return `+57 ${digitos.slice(2, 5)} ${digitos.slice(5, 8)} ${digitos.slice(8)}`
  }
  if (digitos.length === 10) {
    return `+57 ${digitos.slice(0, 3)} ${digitos.slice(3, 6)} ${digitos.slice(6)}`
  }
  if (digitos.length === 7) {
    return `${digitos.slice(0, 3)} ${digitos.slice(3)}`
  }
  return telefono
}

const numeroCOP = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 })

export function formatearCOP(valor: number) {
  return `$ ${numeroCOP.format(valor)} COP`
}

export function numeroWhatsApp(telefono: string) {
  const digitos = telefono.replace(/\D/g, '')
  return digitos.length === 10 ? `57${digitos}` : digitos
}

export function nombreArchivoSeguro(titulo: string) {
  const seguro = titulo
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, '-')
    .trim()
    .replace(/[. ]+$/g, '')
    .slice(0, 100)
  return seguro || 'comprobante'
}

export function nuevoCodigoSeguimiento() {
  const alfabeto = '23456789ABCDEFGHJKMNPQRSTVWXYZ'
  const caracteres: string[] = []
  while (caracteres.length < 12) {
    const bytes = crypto.getRandomValues(new Uint8Array(16))
    for (const byte of bytes) {
      if (byte >= 240) continue
      caracteres.push(alfabeto[byte % alfabeto.length])
      if (caracteres.length === 12) break
    }
  }
  const codigo = caracteres.join('')
  return `TP-${codigo.slice(0, 4)}-${codigo.slice(4, 8)}-${codigo.slice(8, 12)}`
}
