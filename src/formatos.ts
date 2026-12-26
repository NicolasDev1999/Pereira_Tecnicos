export function codigoCliente(id: string) {
  return `CLI-${id.toUpperCase()}`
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
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('').toUpperCase()
}
