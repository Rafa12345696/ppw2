# Facturación CFDI con Facturapi

El comprobante interno se conserva. Debajo se encuentra el formulario de factura fiscal, con descarga de PDF y XML del proveedor. Un PDF impreso del comprobante interno sigue sin ser CFDI.

## 1. Configurar pruebas

1. Crear una cuenta y organización emisora en https://dashboard.facturapi.io/.
2. Obtener la llave secreta de **Test de la organización** (no una llave de usuario). No compartirla ni ponerla en el frontend.
3. Agregar en `back/.env` local y, cuando se publique, en **Environment de Render**:

```ini
FACTURAPI_MODE=test
FACTURAPI_KEY=sk_test_REEMPLAZAR_POR_LA_LLAVE
FACTURACION_LIVE_ENABLED=false
```

No agregar estas variables a Netlify. No subir `.env` al repositorio. No envolver la llave en comillas al introducirla en Render.

4. Desde `back`, ejecutar `npm run build` y reiniciar el servidor. El prebuild regenera Prisma automáticamente. Los campos añadidos a Pedido son opcionales; no se requiere borrar datos ni ejecutar migraciones destructivas.
5. Desde `front`, ejecutar `npm run build` para comprobar el frontend o `npm run dev` para probarlo localmente.
6. Al publicar, desplegar primero el backend y después el frontend. Mantener `PUBLIC_API_URL` de Netlify apuntando a `/graphql` del backend correcto.

## 2. Preparar un pedido

1. Crear y pagar un pedido de prueba en MXN. Debe existir un registro de pago APROBADO por el total del pedido.
2. Como administrador, ir a **Admin → Comprobantes → Ver**.
3. Debajo del comprobante, abrir **Preparar datos fiscales del pedido**.
4. Elegir la forma de pago que realmente se utilizó. No se deduce tarjeta de crédito/débito ni una clave SAT a partir del nombre PayPal o Mercado Pago.
5. Para cada producto, capturar clave SAT de producto, clave de unidad, objeto de impuesto y los impuestos aplicables. La tasa se introduce como porcentaje: por ejemplo, `16` representa `0.16` en la API. No es una recomendación fiscal para los productos de la tienda.
6. Guardar la configuración. En pruebas, dejar desmarcada la confirmación de venta real.

La clasificación y los impuestos, incluyendo el tratamiento de IEPS en bebidas alcohólicas, deben confirmarse con el responsable fiscal. No se asigna IVA ni IEPS por defecto. Los precios históricos del pedido se envían con impuestos incluidos. Esta versión soporta impuestos porcentuales; no cuotas por unidad, impuestos locales ni complementos especiales.

## 3. Solicitar y descargar

1. El cliente entra en **Mis pedidos → Ver comprobante** del pedido preparado.
2. Captura RFC, nombre o razón social, régimen, código postal fiscal y uso de CFDI. Usa los datos de prueba admitidos por Facturapi para las primeras pruebas; no inventes datos de un contribuyente real.
3. Confirma los datos y pulsa **Generar CFDI de prueba**.
4. Al aparecer EMITIDA, descargar PDF y XML. Si aparece PENDIENTE, usar **Actualizar estado**.

Los CFDI de Test no tienen validez fiscal. La pantalla y el nombre del archivo identifican este ambiente.

## 4. Activar emisión real

1. Completar en Facturapi los datos fiscales de la organización emisora y cargar allí su certificado de sello digital (CSD), llave privada y contraseña. No guardar estos archivos en Git ni enviarlos al navegador.
2. Habilitar el servicio/plan de producción con el proveedor y comprobar que el emisor puede timbrar.
3. Revisar la clasificación fiscal del catálogo y realizar la prueba completa en Test antes de activar Live.
4. Configurar **solo en el backend de producción**:

```ini
FACTURAPI_MODE=live
FACTURAPI_KEY=sk_live_REEMPLAZAR_POR_LA_LLAVE
FACTURACION_LIVE_ENABLED=true
```

5. Reiniciar/desplegar Render. Usar únicamente pedidos de ventas reales. El administrador debe comprobar el cobro real en el proveedor y marcar **Confirmo que es una venta con pago real, no sandbox** al preparar el pedido. El registro actual de pagos no almacena el ambiente del cobro: esta revisión humana es necesaria.
6. Solicitar el CFDI desde el pedido con los datos fiscales correctos del receptor, descargar XML/PDF y verificar el timbrado en Facturapi/SAT.

Una factura generada antes en Test no se convierte automáticamente en Live. Se mantienen registros separados por ambiente.

## 5. Errores y recuperación

- **Sin configuración:** revisar llave de organización, modo y habilitación Live en Render; reiniciar el backend.
- **Pedido no preparado:** el administrador debe completar sus datos fiscales.
- **Rechazo 400/401/403/422:** revisar datos del receptor, emisor, impuestos y credenciales en el panel del proveedor. Se permite corregir y volver a solicitar.
- **PROCESANDO / POR_REVISAR / PENDIENTE:** usar Actualizar estado. El backend busca la factura por su referencia externa `elixir-test-ID_PEDIDO` o `elixir-live-ID_PEDIDO` y valida ambiente, moneda e importe antes de asociarla.
- Un timeout, error 500 o conflicto 409 NO libera el intento ni genera otra factura. Si no aparece el resultado, revisar esa referencia con soporte de Facturapi. No borrar el registro ni emitir manualmente otro CFDI sin confirmar primero qué pasó. Un fallo antes de llegar al proveedor puede requerir conciliación técnica; no existe desbloqueo automático inseguro.
- La descarga consulta el estado actual del proveedor y bloquea documentos cancelados.

Una reserva atómica en MongoDB y una clave de idempotencia estable en Facturapi protegen frente a doble clic, solicitudes concurrentes y reintentos. El cliente no puede enviar precios, totales ni impuestos; los importes salen del pedido y la clasificación la prepara el administrador.

## Alcance

- CFDI de ingreso, MXN, PUE, receptor nacional con RFC individual y un pago aprobado por el importe total.
- Preparación fiscal manual por pedido y descarga autenticada de PDF/XML.
- No incluye facturas globales, receptor extranjero, PPD, complementos de pago, cancelación/sustitución desde Elixir ni envío automático por correo.
- La cancelación fiscal se gestiona con el proveedor; Actualizar estado permite reflejarla en Elixir. Cancelar un pedido no cancela un CFDI automáticamente.
- Conservar la misma organización emisora al rotar llaves. Cambiar de organización después de emitir requiere conciliación de los CFDI existentes.

## Verificación del código

Desde `back`:

```powershell
npm run build
npm test
npm run test:e2e
```

Desde `front`: `npm run build`.

Las pruebas de facturación simulan al proveedor; no consumen timbres. Comprobar además el recorrido completo con una llave Test real antes de habilitar Live.

Referencias: https://docs.facturapi.io/docs/quickstart/ y https://docs.facturapi.io/api/.
