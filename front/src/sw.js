/* Service Worker de Elixir (Practica P3-3: offline real)
 *
 * Ciclo:  install  -> guarda el "shell" (CSS, JS, iconos, offline.html)
 *         activate -> borra los caches de versiones anteriores y toma el control
 *         fetch    -> decide de donde responder cada peticion:
 *            - Archivos estaticos (CSS, JS, iconos, fotos, letras) -> CACHE-FIRST
 *            - Paginas del catalogo (inicio, tienda, categoria, producto) -> NETWORK-FIRST
 *            - Paginas privadas o de compra (admin, checkout, pagos...) -> solo red
 *            - Si no hay red ni copia guardada -> offline.html
 *          precarga -> al abrir la tienda guarda en segundo plano todas las fichas y categorias
 *
 * No se guardan: el GraphQL (son POST), el panel de admin, el carrito/checkout ni los pagos.
 */

// Cambiar VERSION obliga a crear caches nuevos y borrar los viejos en "activate"
const VERSION = 'v3'; // v2: rutas en ingles (/en/...) · v3: precarga de todo el catalogo
const CACHE_SHELL = `elixir-shell-${VERSION}`;
const CACHE_ESTATICOS = `elixir-estaticos-${VERSION}`;
const CACHE_PAGINAS = `elixir-paginas-${VERSION}`;
const CACHES_ACTUALES = [CACHE_SHELL, CACHE_ESTATICOS, CACHE_PAGINAS];

const PAGINA_OFFLINE = '/offline.html';

// Lista que @vite-pwa/astro escribe al compilar (los CSS/JS con hash y los iconos)
const ARCHIVOS_DEL_BUILD = (self.__WB_MANIFEST || []).map((e) => new URL(e.url, self.location.origin).pathname);
const SHELL = [...new Set([...ARCHIVOS_DEL_BUILD, PAGINA_OFFLINE])];

// Paginas que se intentan guardar desde la instalacion (si fallan no rompen la instalacion)
const PAGINAS_INICIALES = ['/', '/tienda'];

// Prefijo de idioma (P3-4): /en/tienda se trata igual que /tienda
const sinIdioma = (ruta) => ruta.replace(/^\/en(?=\/|$)/, '') || '/';

// Rutas que nunca se guardan: datos privados o que siempre deben ser actuales
const SOLO_RED = ['/admin', '/checkout', '/pagar', '/pago', '/comprobante', '/mis-pedidos', '/verificar-identidad', '/login', '/registro', '/olvide-password', '/restablecer-password'];

// Paginas del catalogo: se muestran desde la red y, sin red, la ultima copia
const CATALOGO = [/^\/$/, /^\/tienda\/?$/, /^\/categoria\/[^/]+\/?$/, /^\/producto\/[^/]+\/?$/, /^\/carrito\/?$/];

// Otros sitios cuyos archivos se pueden guardar (fotos de productos y letras)
const ORIGENES_ESTATICOS = ['https://res.cloudinary.com', 'https://fonts.googleapis.com', 'https://fonts.gstatic.com'];

/* ---------- install ---------- */
self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const shell = await caches.open(CACHE_SHELL);
      await shell.addAll(SHELL); // si falta algo del shell, la instalacion falla y se reintenta

      const paginas = await caches.open(CACHE_PAGINAS);
      await Promise.allSettled(PAGINAS_INICIALES.map((url) => paginas.add(url)));

      // Actualizacion limpia: la version nueva no espera a que se cierren las pestanas viejas
      await self.skipWaiting();
    })(),
  );
});

/* ---------- activate ---------- */
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const nombres = await caches.keys();
      await Promise.all(
        nombres
          .filter((n) => n.startsWith('elixir-') && !CACHES_ACTUALES.includes(n))
          .map((n) => caches.delete(n)),
      );
      // Toma el control de las pestanas abiertas sin recargar
      await self.clients.claim();
    })(),
  );
});

/* ---------- fetch ---------- */
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return; // GraphQL (POST), formularios, pagos: directo a la red

  const url = new URL(request.url);
  const mismoSitio = url.origin === self.location.origin;

  // Navegacion entre paginas
  if (request.mode === 'navigate' && mismoSitio) {
    if (SOLO_RED.some((r) => url.pathname === r || url.pathname.startsWith(`${r}/`))) {
      event.respondWith(soloRed(request));
    } else if (CATALOGO.some((re) => re.test(sinIdioma(url.pathname)))) {
      event.respondWith(redPrimero(request));
      // Al abrir la tienda con red, se guardan en segundo plano TODAS las fichas y categorias
      if (/^\/(tienda\/?)?$/.test(sinIdioma(url.pathname))) event.waitUntil(precargarCatalogo());
    } else {
      event.respondWith(soloRed(request));
    }
    return;
  }

  // Archivos estaticos: los del build tienen hash en el nombre, nunca cambian
  const esEstatico =
    (mismoSitio && /^\/(_astro|icons|imagenes)\//.test(url.pathname)) ||
    (mismoSitio && /\.(css|js|png|jpe?g|webp|avif|svg|ico|woff2?)$/.test(url.pathname)) ||
    ORIGENES_ESTATICOS.includes(url.origin);

  if (esEstatico) event.respondWith(cachePrimero(request));
});

/* ---------- estrategias ---------- */

// CACHE-FIRST: si esta guardado responde al instante; si no, lo pide y lo guarda
async function cachePrimero(request) {
  const guardado = await caches.match(request);
  if (guardado) return guardado;
  try {
    const respuesta = await fetch(request);
    // "opaque" = foto de otro sitio sin CORS: tambien se puede guardar
    if (respuesta.ok || respuesta.type === 'opaque') {
      const cache = await caches.open(CACHE_ESTATICOS);
      cache.put(request, respuesta.clone());
    }
    return respuesta;
  } catch {
    return new Response('', { status: 504, statusText: 'Sin conexion' });
  }
}

// NETWORK-FIRST: intenta la red (precios y stock al dia); sin red usa la ultima copia
async function redPrimero(request) {
  const cache = await caches.open(CACHE_PAGINAS);
  try {
    const respuesta = await fetch(request);
    if (respuesta.ok) cache.put(request, respuesta.clone());
    return respuesta;
  } catch {
    // Misma pagina aunque cambien filtros como ?q= o ?destacado=
    const guardada = (await cache.match(request)) || (await cache.match(request, { ignoreSearch: true }));
    return guardada || paginaOffline();
  }
}

// Solo red: si falla, explica que esa pagina necesita conexion
async function soloRed(request) {
  try {
    return await fetch(request);
  } catch {
    return paginaOffline();
  }
}

/* ---------- precarga del catalogo ----------
 * Al abrir la tienda el cliente ya tiene los datos de todos los productos, asi que tambien deben poder
 * verse sin red aunque nunca haya abierto su ficha. La lista sale de /sitemap.xml (todas las categorias
 * y productos, en los dos idiomas). Se hace como maximo cada 10 minutos para no gastar datos.
 */
let ultimaPrecarga = 0;
const CADA = 10 * 60 * 1000;
const EN_PARALELO = 4;

async function precargarCatalogo() {
  if (Date.now() - ultimaPrecarga < CADA) return;
  ultimaPrecarga = Date.now();
  try {
    const xml = await (await fetch('/sitemap.xml', { cache: 'no-store' })).text();
    const rutas = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)]
      .map((m) => new URL(m[1]).pathname)
      .filter((ruta) => /^\/(categoria|producto)\//.test(sinIdioma(ruta)));

    const cache = await caches.open(CACHE_PAGINAS);
    // Se descargan de 4 en 4 para no saturar al servidor
    for (let i = 0; i < rutas.length; i += EN_PARALELO) {
      await Promise.allSettled(
        rutas.slice(i, i + EN_PARALELO).map(async (ruta) => {
          const respuesta = await fetch(ruta, { credentials: 'same-origin' });
          if (respuesta.ok) await cache.put(ruta, respuesta);
        }),
      );
    }
  } catch {
    ultimaPrecarga = 0; // sin red o sin sitemap: se reintenta en la siguiente visita
  }
}

async function paginaOffline() {
  return (await caches.match(PAGINA_OFFLINE)) || new Response('Sin conexion', { status: 503 });
}
