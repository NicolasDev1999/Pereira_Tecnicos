# Técnicos Pereira — Sistema de reparación de audio

## Puesta en marcha
1. En la consola de Firebase: crea el proyecto, registra una app web, activa Authentication (correo/contraseña) y Firestore en modo producción.
2. Copia `.env.example` como `.env.local` y completa los valores de la app web. En PowerShell: `Copy-Item .env.example .env.local`.
3. Instala dependencias e inicia Vite. En PowerShell usa `npm.cmd install` y `npm.cmd run dev`; en otras terminales, `npm install` y `npm run dev`.
4. Primer administrador: crea el usuario en Authentication, copia su UID y crea `users/{UID}` con `nombre`, `email`, `rol: "admin"` (texto) y `activo: true` (booleano).
5. Publica el contenido de `firestore.rules` en Firestore → Reglas.
6. Publicar la aplicación: `npm.cmd run build` (PowerShell) o `npm run build`, luego `npx firebase-tools login` y `npx firebase-tools deploy --project TU_PROYECTO`.

## Publicación gratis en GitHub Pages
1. Este proyecto se publica en el repositorio **público** `NicolasDev1999/Pereira_Tecnicos` (GitHub Free permite Pages gratis en repositorios públicos). No subas `.env.local`.
2. En el repositorio abre **Settings → Secrets and variables → Actions → Variables** y agrega `APIKEY`, `AUTHDOMAIN`, `PROJECTID`, `APPID` y `MESSAGINGSENDERID` con los valores correspondientes de la app web de Firebase. `MEASUREMENTID` no se usa.
3. En **Settings → Pages**, selecciona **GitHub Actions** como origen. Cada push a `main` construirá y publicará el sitio; la primera ejecución también puede iniciarse desde **Actions**.
4. En Firebase Authentication → Settings → Authorized domains, agrega `nicolasdev1999.github.io`. Publica también `firestore.rules` en Firebase; GitHub Pages aloja la interfaz, pero no despliega ni ejecuta Firestore.
5. La dirección será `https://nicolasdev1999.github.io/Pereira_Tecnicos/`. La configuración web de Firebase queda visible en el navegador por diseño: protege los datos con las reglas de Firestore y no subas claves de servicio ni credenciales privadas.

## Recepción
- Los roles `admin` y `recepcion` pueden registrar y consultar clientes y crear órdenes de reparación.
- No se solicita documento de identidad: cada cliente recibe automáticamente un código `CLI-...` basado en su ID de Firestore.
- El teléfono se usa para evitar clientes duplicados; cada orden recibe un consecutivo anual `REP-AAAA-00001`.
- Una orden puede incluir varios renglones de equipo, cada uno con cantidad recibida, falla y detalles físicos opcionales (color, tapas o tornillos faltantes); comparten técnico, seguimiento y presupuesto/pagos. El formato visible del teléfono agrupa los dígitos y los valores se muestran en COP.
- Para registrar una entrega, la orden debe tener presupuesto y el total abonado debe cubrirlo. El comprobante se actualiza al recibir el pago; compartirlo por WhatsApp sigue siendo manual.
- En finanzas, el check **Marcar como pago completo** registra automáticamente el saldo restante como un pago completo y lo deja identificado en el historial.
- El directorio conserva todos los clientes, permite buscarlos y muestra 20 por página.
- Las órdenes entregadas se apartan del tablero activo y aparecen en **Archivo**, agrupadas por fecha y consultables por día, semana o mes. Las órdenes reabiertas por garantía vuelven al tablero activo.
- El dashboard de **Estadísticas** está disponible solo para admin y abre en la semana actual; permite revisar órdenes por estado, entradas y entregas del periodo, clientes y abonos acumulados.
- El comprobante compacto tipo tarjeta se puede imprimir o descargar como PDF; incluye los datos esenciales, sello de agua TP y QR de seguimiento, y se puede compartir por WhatsApp.
- Las órdenes entregadas se pueden reabrir por garantía; conservan el número, el ID de cinta y el código de seguimiento, y el cambio queda en el historial.
- Una orden reabierta por garantía queda marcada durante ese ciclo; al volver a entregarla no exige ni registra un segundo pago. La marca se limpia al completar la entrega y el historial conserva el detalle.
- Al completar el pago, WhatsApp se abre con el total cancelado y el mismo ID de orden. El comprobante muestra el pago y un QR para consultar el estado.
- Cada recibo incluye un código privado y un enlace `/consulta?codigo=...` para revisar el estado sin crear una cuenta. Publica las reglas actuales de `firestore.rules` en Firebase antes de probar esta consulta.
- Para crear la primera orden, crea primero un cliente.
- El administrador puede eliminar clientes sin órdenes asociadas, órdenes (incluyendo historial, pagos, custodia, alertas, seguimiento y notas técnicas) y perfiles de usuario, con confirmación. Al borrar un usuario, sus órdenes quedan sin técnico; su cuenta de Firebase Authentication no se elimina desde la aplicación web.
- Solo admin puede corregir los datos de una orden desde **Corregir datos**: cliente, equipos y cantidades, detalles de recepción, falla, prioridad, fecha estimada y presupuesto. El estado, su historial, el número y el código de seguimiento no se editan; el seguimiento público se sincroniza con las correcciones.
- Admin también puede editar los datos maestros de clientes, conservando la unicidad del teléfono. Las órdenes existentes guardan una copia histórica del contacto; para actualizar esa copia, corrige la orden y vuelve a seleccionar el cliente.
- Admin puede corregir el monto de un pago ya registrado; queda el nombre y la fecha de la corrección y se recalcula el total abonado. Recepción conserva el registro normal de pagos.

## Técnicos
- Admin crea cuentas con rol `tecnico` en **Usuarios**. En **Órdenes**, admin y recepción asignan las órdenes a técnicos activos.
- El rol `tecnico` ve únicamente sus órdenes asignadas y puede avanzar el trabajo de recibido a diagnóstico, reparación, espera de repuesto y listo.
- Cada cambio de estado queda en el historial. Al marcarse entregada, sale de **Mis órdenes** y pasa a **Entregadas**; el técnico puede archivarla desde allí.
- El técnico puede solicitar un repuesto describiéndolo; queda una alerta amarilla para administración y recepción. Si marca el equipo como no reparable, la alerta es roja y recepción puede registrar su devolución.
- El técnico puede editar únicamente el presupuesto estimado; no ve ni registra abonos ni puede marcar pago completo. Cada cambio del presupuesto genera una alerta para administración y recepción. Admin y recepción conservan la gestión de pagos.
- Administración y recepción reciben alertas persistentes dentro de la aplicación cuando el técnico cambia el estado. La bandeja funciona en tiempo real mientras haya conexión.
- El espacio del técnico busca por recibo, código de cliente, nombre, teléfono, correo, equipo o falla.
- Cada técnico puede guardar notas privadas por orden y archivar/restaurar personalmente las órdenes entregadas; esto no las elimina ni las oculta a recepción/admin.
- Las fichas se mantienen contraídas hasta abrirlas; muestran enlaces para llamar, usar WhatsApp o enviar correo.

## Arquitectura
SPA en React conectada directamente a Auth y Firestore. Sin servidor: la seguridad vive en `firestore.rules`.
Etapa 1 usa archivos planos en `src/`; desde la Etapa 2 se separa en `modules/{clientes,ordenes,tecnicos,mensajes,dashboard}`, `components/`, `services/` (incluye una interfaz `FileStorage` para sumar Storage después), `types/` y `utils/`.

## Firestore
- `users/{uid}`: nombre, email, rol, activo
- `customers/{id}`: nombre, teléfono, teléfono normalizado, correo, dirección (el ID del documento es automático)
- `customerKeys/{telefono}`: evita clientes duplicados
- `counters/{año}`: consecutivo REP-2026-00001, con transacción
- `repairOrders/{id}`: número, clienteId, copia de nombre, correo y teléfono, `equipos` (lista de equipo, cantidad, falla y detalles de recepción), resumen de equipo/falla, técnicoId, estado, prioridad, fechas, presupuesto total, pagos y searchTokens
  - `entregadoEn`: fecha de entrega, usada para organizar el archivo y las estadísticas
  - `history/{id}`: estado anterior y nuevo, usuario, fecha, comentario (registro inmutable de recepción y cambios de estado)
- `users/{uid}/technicianEntries/{orderId}`: archivo personal y nota privada del técnico asignado
- `publicOrderStatus/{codigo}`: equipo y estado mínimos para la consulta pública por código privado (lectura individual, sin listados)
- `adminNotifications/{id}`: cambios de estado y solicitudes de repuestos para la bandeja privada del administrador
- `conversations/{id}` (participantes, ordenId) y su subcolección `messages`
- `notifications`, `equipmentCategories`, `spareParts`

Índices compuestos previstos: `tecnicoId+estado+actualizadoEn`, `estado+fechaEstimada`, `clienteId+creadoEn`.

## Plan Spark y Blaze
- Gratis (con cuotas): Authentication con correo, Firestore, Hosting y FCM (recepción y registro de dispositivos).
- Requiere Blaze: Cloud Storage (fotos) y Cloud Functions (envío automático de push, borrar o bloquear cuentas de Auth desde la app). El envío push también puede hacerse desde un servidor propio seguro.
- Limitación: desactivar un usuario le quita el acceso a los datos, pero su cuenta sigue en Authentication.

## Etapas
1. Base, autenticación y roles (hecha)
2. Clientes, recepción, órdenes y comprobante PDF (hecha)
3. Técnicos, estados e historial (hecha)
4. Mensajería, notificaciones y dashboard
5. Endurecimiento, pruebas de reglas, documentación y despliegue
