# Elixir - frontend

Sitio de Elixir en Astro 7 con islas de React. La documentacion completa esta en el [README principal](../README.md).

```powershell
copy .env.example .env
$env:NETLIFY_DEV = "1"
npm install
npm run dev       # http://localhost:4321
npm run build
```

Regla de prerender: `tienda`, `categoria/[id]`, `producto/[id]` y `admin/editar/[id]` NO llevan `export const prerender = true` porque piden datos en cada visita. Las demas paginas si.

## Auditoria de calidad (Practica P3-1)

Lighthouse en Chrome (incognito) > F12 > Lighthouse > Mode: Navigation, Device: Mobile.

Paginas auditadas:

- Inicio: `/tienda`
- Categoria: `/categoria/<id>` (cualquier categoria con productos)
- Producto: `/producto/<id>`

Antes de auditar el sitio publicado abre la tienda una vez: el backend en Render tarda en despertar y eso baja Performance.

SEO: `canonical` y Open Graph en `src/layouts/Base.astro`, JSON-LD `Product` en `src/pages/producto/[id].astro`, `sitemap.xml` en `src/pages/sitemap.xml.ts` y `public/robots.txt`.

## PWA instalable (Practica P3-2)

- Integracion: `@vite-pwa/astro` en `astro.config.mjs` (genera `manifest.webmanifest`, `sw.js` y los enlaza).
- Manifiesto: `name`, `short_name`, `start_url` (`/tienda`), `scope`, `display: standalone`, `theme_color` (`--c-marca` #6b1d2a) y `background_color` (`--c-fondo` #ffffff).
- Iconos en `public/icons/`: 192, 512 y maskable 512 (letra dentro del 80 % central).
- Boton propio "Instalar app" con `beforeinstallprompt`: `src/components/islands/BotonInstalar.jsx`.
- Desde la P3-3 el Service Worker es propio (`src/sw.js`), ver abajo.

Probar en local sin levantar el backend:

```powershell
npm install
# en .env: PUBLIC_API_URL=https://ppw2.onrender.com/graphql
npm run build
npm run preview
```

Verificar: DevTools > Application > Manifest (seccion Installability sin errores) y el icono de instalar en la barra de direcciones.

## Offline real (Practica P3-3)

- Service Worker escrito a mano: `src/sw.js` (`@vite-pwa/astro` con `strategies: 'buildSW'` solo le inyecta la lista de archivos del build).
- `install`: precache del shell (CSS, JS, iconos y `offline.html`) y de `/` y `/tienda`; luego `skipWaiting()`.
- `activate`: borra los caches de versiones anteriores y `clients.claim()`.
- `fetch`:
  - **cache-first** para CSS, JS, iconos, fotos (Cloudinary) y letras;
  - **network-first** para inicio, tienda, categoria, producto y carrito;
  - **solo red** para admin, checkout, pagos, pedidos y cuenta (si no hay red, `offline.html`).
- `public/offline.html`: respaldo cuando la pagina no esta guardada; lista lo que si se puede ver sin red.
- `AvisoConexion.jsx`: barra "Sin conexion" con aviso de precios de la ultima visita.
- Para publicar cambios del SW, subir `VERSION` en `src/sw.js`.

Probar: `npm run build` y `npm run preview` (o el sitio publicado), visitar tienda y un producto, DevTools > Network > **Offline** y recargar.

## Cualquier pantalla e idioma (Practica P3-4)

- `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">` en `src/layouts/Base.astro`.
- CSS mobile-first (`src/index.css`): la base es el telefono y se agrega con `@media (min-width: 360px | 768px | 1200px)`. Sin scroll horizontal de 320 px en adelante.
- Telefono acostado: `@media (orientation: landscape) and (max-height: 500px)`; altos con `dvh`.
- Zonas seguras con `env(safe-area-inset-*)` (barra superior, contenedores, pie, avisos y ventana de edad).
- i18n de Astro en `astro.config.mjs`: `defaultLocale: 'es'`, `locales: ['es', 'en']`, `prefixDefaultLocale: false`.
- Paginas en ingles: `/en`, `/en/tienda`, `/en/categoria/<id>`, `/en/producto/<id>` (`src/pages/en/`). Las dos versiones usan los mismos componentes de `src/components/paginas/`.
- Textos en `src/i18n/ui.js`; las islas React los reciben con `lang` (`src/i18n/react.jsx`).
- `<html lang>`, `<link rel="alternate" hreflang>` (es, en, x-default) y selector ES | EN en la barra superior.
- Lo que viene de la base de datos (nombres y descripciones de productos) no se traduce. Carrito, checkout, cuenta y admin siguen solo en espanol.
