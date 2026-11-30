// Arranque, estado global, router por hash, menú y tiempo real
import { supabase, cargarContexto, traducirError } from './supabase.js';
import { primerDiaMes, toast, fmtEuro, esc } from './utils.js';
import { icono } from './iconos.js';
import { avatar } from './ui.js';
import * as login from './vistas/login.js';
import * as onboarding from './vistas/onboarding.js';
import * as resumen from './vistas/resumen.js';
import * as gastos from './vistas/gastos.js';
import * as suscripciones from './vistas/suscripciones.js';
import * as ajustes from './vistas/ajustes.js';

const RUTAS = { resumen, gastos, suscripciones, ajustes };
const RUTA_INICIAL = 'resumen';
const MENU = [
    { ruta: 'resumen', texto: 'Resumen', icono: 'resumen' },
    { ruta: 'gastos', texto: 'Gastos', icono: 'gastos' },
    { ruta: 'suscripciones', texto: 'Fijos', icono: 'fijos' },
    { ruta: 'ajustes', texto: 'Ajustes', icono: 'ajustes' },
];

const estado = {
    user: null,
    hogar: null,
    miembros: [],
    categorias: [],
    mes: primerDiaMes(new Date()),   // mes que se está viendo (compartido entre pestañas)
    propios: new Set(),              // ids que acabo de tocar yo (para no avisarme a mí mismo)
    canal: null,
    instalar: null,                  // evento para instalar la app (Chrome/Edge)
};

const app = document.getElementById('app');
const nav = document.getElementById('nav');
let primeraPantalla = true;   // al arrancar no se mueve el foco; al navegar, sí (al título)

// Lo que reciben las vistas
const ctx = {
    estado,
    pintar,
    async recargarContexto() {
        await recargarContexto();
        pintarMenu();
    },
    async alEntrarEnHogar() {
        await recargarContexto();
        conectarRealtime();
        location.hash = '#/' + RUTA_INICIAL;
        pintar();
    },
    marcarPropio(id) {
        estado.propios.add(id);
        setTimeout(() => estado.propios.delete(id), 15000);
    },
    nombreDe(userId) {
        return estado.miembros.find((m) => m.user_id === userId)?.nombre_mostrar ?? 'Alguien';
    },
};

// ---------- Sesión ----------

async function alCambiarSesion(session) {
    const user = session?.user ?? null;
    if (user?.id === estado.user?.id && estado.hogar) return; // nada nuevo
    estado.user = user;
    desconectarRealtime();
    estado.hogar = null;
    if (user) {
        try {
            await recargarContexto();
        } catch (e) {
            return pintarError(e);
        }
        conectarRealtime();
    }
    pintar();
}

async function recargarContexto() {
    const datos = await cargarContexto(estado.user.id);
    Object.assign(estado, datos);
}

// ---------- Pintado ----------

function pintarMenu() {
    if (!estado.hogar) return;
    const ruta = estado.ruta;
    nav.innerHTML = `
        <div class="nav-marca">
            <span class="marca-logo">${icono('casa', 22)}</span>
            <span><b>Gastos de casa</b><small>${esc(estado.hogar.nombre)}</small></span>
        </div>
        ${MENU.map((m) => `
            <a href="#/${m.ruta}" class="${m.ruta === ruta ? 'activa' : ''}" ${m.ruta === ruta ? 'aria-current="page"' : ''}>
                ${icono(m.icono)}<span>${m.texto}</span></a>`).join('')}
        <div class="nav-pie">
            <div class="avatares">
                ${estado.miembros.map((m) => avatar(ctx, { pagado_por: m.user_id }, 'mini')).join('')}
                ${avatar(ctx, { cuenta_comun: true }, 'mini')}
                <span>${estado.miembros.map((m) => esc(m.nombre_mostrar)).join(' y ')}</span>
            </div>
        </div>`;
}

function pintar() {
    document.body.classList.remove('con-nav');
    if (!estado.user) {
        nav.hidden = true;
        return login.render(app, ctx);
    }
    if (!estado.hogar) {
        nav.hidden = true;
        return onboarding.render(app, ctx);
    }
    let ruta = location.hash.replace(/^#\/?/, '');
    if (!RUTAS[ruta]) ruta = RUTA_INICIAL;
    estado.ruta = ruta;
    nav.hidden = false;
    document.body.classList.add('con-nav');
    pintarMenu();
    const titulo = MENU.find((m) => m.ruta === ruta)?.texto;
    document.title = `${titulo} · Gastos de casa`;
    RUTAS[ruta].render(app, ctx);
    window.scrollTo(0, 0);
    // Lectores de pantalla y teclado: al cambiar de pantalla, el foco va a su título
    if (!primeraPantalla) app.querySelector('h1')?.focus({ preventScroll: true });
    primeraPantalla = false;
}

function pintarError(e) {
    nav.hidden = true;
    document.body.classList.remove('con-nav');
    app.innerHTML = `
        <div class="acceso">
            <div class="acceso-caja tarjeta formulario centrado">
                <h1>Algo ha fallado</h1>
                <p class="error">${esc(traducirError(e))}</p>
                <button class="boton primario" id="reintentar">Reintentar</button>
                <button class="boton enlace" id="salir">Cerrar sesión</button>
            </div>
        </div>`;
    app.querySelector('#reintentar').onclick = () => { estado.user = null; arrancar(); };
    app.querySelector('#salir').onclick = () => supabase.auth.signOut();
}

// ---------- Tiempo real ----------

function conectarRealtime() {
    desconectarRealtime();
    if (!estado.hogar) return;
    const filtro = `hogar_id=eq.${estado.hogar.id}`;
    let canal = supabase.channel(`hogar-${estado.hogar.id}`);
    for (const tabla of ['gastos', 'suscripciones', 'categorias']) {
        for (const event of ['INSERT', 'UPDATE']) {
            canal = canal.on('postgres_changes', { event, schema: 'public', table: tabla, filter: filtro },
                (p) => alCambio(tabla, p));
        }
        // Los DELETE no admiten filtro: llegan solo con el id
        canal = canal.on('postgres_changes', { event: 'DELETE', schema: 'public', table: tabla },
            (p) => alCambio(tabla, p));
    }
    estado.canal = canal.subscribe();
}

function desconectarRealtime() {
    if (estado.canal) supabase.removeChannel(estado.canal);
    estado.canal = null;
}

let refrescoPendiente = null;
async function alCambio(tabla, p) {
    const id = p.new?.id ?? p.old?.id;
    const mio = estado.propios.has(id) || (p.eventType === 'INSERT' && p.new.creado_por === estado.user.id);

    if (tabla === 'gastos' && !mio) avisarGasto(p);

    // Alguien nuevo en el hogar o categorías cambiadas → recargar datos base
    const desconocido = p.new?.pagado_por && !estado.miembros.some((m) => m.user_id === p.new.pagado_por);
    if (tabla === 'categorias' || desconocido) {
        try { await ctx.recargarContexto(); } catch { /* se reintentará en el próximo cambio */ }
    }

    // Agrupa ráfagas de cambios en un solo refresco
    clearTimeout(refrescoPendiente);
    refrescoPendiente = setTimeout(() => RUTAS[estado.ruta]?.refrescar?.(ctx), 250);
}

function avisarGasto(p) {
    const otro = estado.miembros.find((m) => m.user_id !== estado.user.id)?.nombre_mostrar ?? 'Alguien';
    if (p.eventType === 'INSERT') {
        toast(`${ctx.nombreDe(p.new.creado_por)} ha añadido: ${p.new.concepto} · ${fmtEuro(p.new.importe)}`);
    } else if (p.eventType === 'UPDATE') {
        toast(`${otro} ha editado: ${p.new.concepto} · ${fmtEuro(p.new.importe)}`);
    } else if (p.eventType === 'DELETE' && gastos.idsVisibles.has(p.old.id)) {
        toast(`${otro} ha borrado un gasto`);
    }
}

// ---------- Conexión ----------

function actualizarConexion() {
    const offline = !navigator.onLine;
    const aviso = document.getElementById('offline');
    aviso.innerHTML = `${icono('sinconexion', 16)} Sin conexión · no se pueden guardar cambios`;
    aviso.hidden = !offline;
    document.body.classList.toggle('sin-conexion', offline);
}

// ---------- Arranque ----------

async function arrancar() {
    const { data: { session } } = await supabase.auth.getSession();
    await alCambiarSesion(session);
}

supabase.auth.onAuthStateChange((evento, session) => {
    // setTimeout: no llamar a Supabase dentro del propio callback de auth
    if (evento === 'SIGNED_IN' || evento === 'SIGNED_OUT') setTimeout(() => alCambiarSesion(session), 0);
});
window.addEventListener('hashchange', pintar);
// "Saltar al contenido": mover el foco sin cambiar el #ruta de la dirección
document.querySelector('.saltar')?.addEventListener('click', (ev) => {
    ev.preventDefault();
    (app.querySelector('h1') ?? app).focus();
});
window.addEventListener('online', actualizarConexion);
window.addEventListener('offline', actualizarConexion);

// Al volver a la app, refrescar por si algo se perdió con la pantalla apagada
document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState !== 'visible' || !estado.hogar) return;
    try { await ctx.recargarContexto(); } catch { return; }
    RUTAS[estado.ruta]?.refrescar?.(ctx);
});

// Botón "+" de cada pantalla (escritorio y móvil); atajo: tecla N
document.addEventListener('click', (ev) => {
    if (ev.target.closest('[data-nuevo]')) RUTAS[estado.ruta]?.nuevo?.(ctx);
});
// keyup (no keydown): así la "n" no acaba escrita en el campo que se enfoca al abrir
document.addEventListener('keyup', (ev) => {
    const escribiendo = ev.target.closest?.('input, textarea, select, [contenteditable]');
    if (ev.key?.toLowerCase() === 'n' && !escribiendo && !ev.ctrlKey && !ev.metaKey && !ev.altKey
        && estado.hogar && !document.body.classList.contains('con-hoja')) {
        RUTAS[estado.ruta]?.nuevo?.(ctx);
    }
});

// ---------- App instalable ----------

window.addEventListener('beforeinstallprompt', (ev) => {
    ev.preventDefault();
    estado.instalar = ev;
    if (estado.ruta === 'ajustes') ajustes.refrescar(ctx);
});
window.addEventListener('appinstalled', () => {
    estado.instalar = null;
    toast('App instalada 🎉');
});
if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}

actualizarConexion();
arrancar();
