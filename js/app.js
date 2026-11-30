// Arranque, estado global, router por hash y tiempo real
import { supabase, cargarContexto, traducirError } from './supabase.js';
import { primerDiaMes, toast, fmtEuro, esc } from './utils.js';
import * as login from './vistas/login.js';
import * as onboarding from './vistas/onboarding.js';
import * as resumen from './vistas/resumen.js';
import * as gastos from './vistas/gastos.js';
import * as suscripciones from './vistas/suscripciones.js';
import * as ajustes from './vistas/ajustes.js';

const RUTAS = { resumen, gastos, suscripciones, ajustes };
const RUTA_INICIAL = 'resumen';

const estado = {
    user: null,
    hogar: null,
    miembros: [],
    categorias: [],
    mes: primerDiaMes(new Date()),   // mes que se está viendo (compartido entre pestañas)
    propios: new Set(),              // ids que acabo de tocar yo (para no avisarme a mí mismo)
    canal: null,
};

const app = document.getElementById('app');
const nav = document.getElementById('nav');

// Lo que reciben las vistas
const ctx = {
    estado,
    pintar,
    recargarContexto,
    // Al crear o unirse a un hogar
    async alEntrarEnHogar() {
        await recargarContexto();
        conectarRealtime();
        location.hash = '#/' + RUTA_INICIAL;
        pintar();
    },
    // Marca un id como cambio mío durante unos segundos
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

function pintar() {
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
    nav.hidden = false;
    for (const a of nav.querySelectorAll('a')) {
        a.classList.toggle('activa', a.getAttribute('href') === '#/' + ruta);
    }
    estado.ruta = ruta;
    RUTAS[ruta].render(app, ctx);
}

function pintarError(e) {
    nav.hidden = true;
    app.innerHTML = `
        <section class="pantalla centrada">
            <h1>Algo ha fallado</h1>
            <p class="error">${esc(traducirError(e))}</p>
            <button class="boton primario" id="reintentar">Reintentar</button>
            <button class="boton enlace" id="salir">Cerrar sesión</button>
        </section>`;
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
        try { await recargarContexto(); } catch { /* se reintentará en el próximo cambio */ }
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
    document.getElementById('offline').hidden = !offline;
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
window.addEventListener('online', actualizarConexion);
window.addEventListener('offline', actualizarConexion);
// Al volver a la app, refrescar por si algo se perdió con la pantalla apagada
document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState !== 'visible' || !estado.hogar) return;
    try { await recargarContexto(); } catch { return; }
    RUTAS[estado.ruta]?.refrescar?.(ctx);
});

actualizarConexion();
arrancar();
