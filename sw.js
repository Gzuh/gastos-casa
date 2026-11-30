// Service worker: solo la "carcasa" de la app (HTML, CSS, JS, iconos).
// Los datos van siempre a Supabase: sin conexión no se puede guardar.
// Estrategia "primero la red": online siempre ves la última versión publicada;
// sin red se sirve la copia guardada para que al menos la app abra.
const CACHE = 'gastos-v1';
const CARCASA = [
    './', './index.html', './manifest.json', './css/estilos.css',
    './js/app.js', './js/config.js', './js/supabase.js', './js/utils.js', './js/ui.js', './js/iconos.js',
    './js/vistas/login.js', './js/vistas/onboarding.js', './js/vistas/resumen.js',
    './js/vistas/gastos.js', './js/vistas/suscripciones.js', './js/vistas/ajustes.js',
    './icons/icono.svg', './icons/icono-192.png',
];

self.addEventListener('install', (ev) => {
    ev.waitUntil(caches.open(CACHE).then((c) => c.addAll(CARCASA)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (ev) => {
    ev.waitUntil(
        caches.keys()
            .then((claves) => Promise.all(claves.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
            .then(() => self.clients.claim()),
    );
});

self.addEventListener('fetch', (ev) => {
    const req = ev.request;
    if (req.method !== 'GET') return;
    const url = new URL(req.url);
    const propio = url.origin === self.location.origin;
    const libreria = url.hostname === 'esm.sh';
    if (!propio && !libreria) return; // Supabase y demás: directo a la red, nunca a caché

    // no-cache en lo propio: siempre se valida con el servidor (adiós Ctrl+F5 tras publicar)
    ev.respondWith(
        fetch(req, propio ? { cache: 'no-cache' } : {})
            .then((res) => {
                if (res.ok) {
                    const copia = res.clone();
                    caches.open(CACHE).then((c) => c.put(req, copia));
                }
                return res;
            })
            .catch(async () => (await caches.match(req))
                ?? (req.mode === 'navigate' ? caches.match('./index.html') : Response.error())),
    );
});
