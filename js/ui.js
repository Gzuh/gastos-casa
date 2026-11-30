// Piezas de interfaz que comparten las pantallas
import { icono } from './iconos.js';
import { esc, fmtMes } from './utils.js';

// ---------- Pagador: color y avatar ----------
// Cuenta común = c1 (verde), quien creó el hogar = c2 (rojo), la otra persona = c3 (morado)

export function clasePagador(ctx, { cuenta_comun, pagado_por }) {
    if (cuenta_comun) return 'c1';
    const m = ctx.estado.miembros.find((x) => x.user_id === pagado_por);
    return m?.rol === 'owner' ? 'c2' : 'c3';
}

export function nombrePagador(ctx, g) {
    return g.cuenta_comun ? 'Cuenta común' : ctx.nombreDe(g.pagado_por);
}

export function avatar(ctx, g, extra = '') {
    const clase = clasePagador(ctx, g);
    const nombre = nombrePagador(ctx, g);
    const dentro = g.cuenta_comun ? icono('banco', 14) : esc(nombre.charAt(0).toUpperCase());
    return `<span class="avatar ${clase} ${extra}" title="${esc(nombre)}" aria-hidden="true">${dentro}</span>`;
}

// Selector "quién pagó" con avatares (radio name = name)
export function selectorPagador(ctx, valor, name = 'quien') {
    const opciones = [
        ...ctx.estado.miembros.map((m) => ({ valor: m.user_id, g: { pagado_por: m.user_id }, texto: m.nombre_mostrar })),
        { valor: 'comun', g: { cuenta_comun: true }, texto: 'Común' },
    ];
    return `
        <div class="segmentado pagadores" role="radiogroup">
            ${opciones.map((o) => `
                <label><input type="radio" name="${name}" value="${o.valor}" ${o.valor === valor ? 'checked' : ''}>
                    <span>${avatar(ctx, o.g, 'mini')} ${esc(o.texto)}</span></label>`).join('')}
        </div>`;
}

// Selector de categoría en pastillas (radio name = "categoria")
export function selectorCategoria(categorias, valor) {
    return `
        <div class="pastillas" role="radiogroup">
            ${categorias.map((c) => `
                <label class="pastilla"><input type="radio" name="categoria" value="${c.id}" ${c.id === valor ? 'checked' : ''}>
                    <span>${esc(c.icono ?? '📦')} ${esc(c.nombre)}</span></label>`).join('')}
            <label class="pastilla"><input type="radio" name="categoria" value="" ${!valor ? 'checked' : ''}>
                <span class="suave">Sin categoría</span></label>
        </div>`;
}

// ---------- Estructura de pantalla ----------

export function cabecera({ titulo, subtitulo = '', boton = '' }) {
    return `
        <header class="cabecera">
            <div>
                <h1 tabindex="-1">${titulo}</h1>
                ${subtitulo ? `<p class="suave" id="subtitulo">${subtitulo}</p>` : ''}
            </div>
            ${boton ? `<button class="boton primario solo-escritorio" data-nuevo aria-keyshortcuts="n">${icono('mas', 18)} ${boton}</button>` : ''}
        </header>`;
}

export function fab(etiqueta) {
    return `<button class="fab solo-movil" data-nuevo aria-label="${esc(etiqueta)}" aria-keyshortcuts="n">${icono('mas', 28)}</button>`;
}

export function selectorMes(mes) {
    return `
        <div class="selector-mes">
            <button class="boton-icono" id="mes-ant" aria-label="Mes anterior">${icono('izquierda')}</button>
            <span id="titulo-mes" aria-live="polite">${esc(fmtMes(mes))}</span>
            <button class="boton-icono" id="mes-sig" aria-label="Mes siguiente">${icono('derecha')}</button>
        </div>`;
}

export function esqueleto(filas = 3, alto = 64) {
    return `<div class="esqueletos" role="status"><span class="sr">Cargando…</span>${`<div class="esqueleto" style="height:${alto}px" aria-hidden="true"></div>`.repeat(filas)}</div>`;
}

export function vacio(emoji, titulo, texto = '') {
    return `
        <div class="vacio">
            <div class="vacio-icono" aria-hidden="true">${emoji}</div>
            <p class="vacio-titulo">${titulo}</p>
            ${texto ? `<p class="suave">${texto}</p>` : ''}
        </div>`;
}

// ---------- Hoja / diálogo ----------
// Móvil: hoja que sube desde abajo. Escritorio: diálogo centrado.
// Se cierra con Esc, la X, tocando fuera o cambiando de pestaña.

export function abrirHoja({ titulo, cuerpo }) {
    const velo = document.createElement('div');
    velo.className = 'velo';
    velo.innerHTML = `
        <form class="hoja formulario" novalidate role="dialog" aria-modal="true" aria-label="${esc(titulo)}">
            <div class="hoja-cabecera">
                <h2>${esc(titulo)}</h2>
                <button type="button" class="boton-icono plano" data-cerrar aria-label="Cerrar">${icono('cerrar')}</button>
            </div>
            ${cuerpo}
        </form>`;
    const anterior = document.activeElement;
    document.body.append(velo);
    document.body.classList.add('con-hoja');
    const fondo = ['app', 'nav', 'offline'].map((id) => document.getElementById(id)).filter(Boolean);
    fondo.forEach((el) => { el.inert = true; });
    const form = velo.querySelector('form');
    form.tabIndex = -1;
    // Si quien abre no enfoca un campo, el foco va al diálogo (para teclado y lector de pantalla)
    setTimeout(() => { if (!form.contains(document.activeElement)) form.focus(); }, 0);

    const alTeclado = (ev) => { if (ev.key === 'Escape') cerrar(); };
    function cerrar() {
        velo.classList.add('cerrando');
        document.body.classList.remove('con-hoja');
        fondo.forEach((el) => { el.inert = false; });
        window.removeEventListener('hashchange', cerrar);
        document.removeEventListener('keydown', alTeclado);
        setTimeout(() => velo.remove(), 160);
        anterior?.focus?.();
    }
    window.addEventListener('hashchange', cerrar);
    document.addEventListener('keydown', alTeclado);
    velo.addEventListener('mousedown', (ev) => { if (ev.target === velo) cerrar(); });
    form.querySelector('[data-cerrar]').onclick = cerrar;

    const error = form.querySelector('.error');
    error?.setAttribute('role', 'alert');
    const fallo = (texto) => {
        if (!error) return;
        error.textContent = texto;
        error.hidden = false;
        error.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    };
    return { velo, form, cerrar, fallo };
}

// Confirmación dentro de un botón: primer toque cambia el texto, segundo confirma
export function confirmarEnBoton(boton, texto, accion) {
    if (!boton.classList.contains('confirmando')) {
        const original = boton.innerHTML;
        boton.classList.add('confirmando');
        boton.textContent = texto;
        setTimeout(() => {
            if (boton.isConnected && boton.classList.contains('confirmando')) {
                boton.classList.remove('confirmando');
                boton.innerHTML = original;
            }
        }, 4000);
        return;
    }
    boton.classList.remove('confirmando');
    accion();
}
