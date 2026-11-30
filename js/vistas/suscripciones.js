// Gastos fijos: alquiler, suscripciones, seguros… (tabla "suscripciones")
import { supabase, traducirError } from '../supabase.js';
import {
    esc, fmtEuro, hoyISO, deISO, parseImporte, hayConexion, toast,
    normalizarIban, ibanValido, fmtIban, copiar,
} from '../utils.js';
import { icono } from '../iconos.js';
import {
    avatar, nombrePagador, selectorPagador, selectorCategoria, cabecera, fab,
    esqueleto, vacio, abrirHoja, confirmarEnBoton,
} from '../ui.js';

const PERIODOS = {
    mensual: { nombre: 'Mensual', sufijo: '/mes' },
    anual: { nombre: 'Anual', sufijo: '/año' },
    trimestral: { nombre: 'Trimestral', sufijo: '/trim.' },
    semanal: { nombre: 'Semanal', sufijo: '/semana' },
};
const fmtFecha = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short' });

let peticion = 0;
let verPausados = false;
let todos = [];                                   // fijos cargados
const filtro = { quien: 'todos', cat: 'todas' };  // cat: 'todas' | 'sin' | id

export function render(app, ctx) {
    app.innerHTML = `
        <section class="pantalla">
            ${cabecera({ titulo: 'Gastos fijos', boton: 'Añadir fijo' })}
            <div class="herramientas">
                <div class="filtros" id="filtros-fijos" role="group" aria-label="Filtrar por quién paga"></div>
                <select id="filtro-cat-fijos" class="selector-cat" aria-label="Filtrar por categoría"></select>
            </div>
            <div id="fijos">${esqueleto(1, 130)}<div style="height:1rem"></div>${esqueleto(3, 120)}</div>
        </section>
        ${fab('Añadir gasto fijo')}`;
    app.querySelector('#filtro-cat-fijos').addEventListener('change', (ev) => {
        filtro.cat = ev.target.value;
        pintarTodo(ctx);
    });
    pintarFiltros(ctx);
    refrescar(ctx);
}

export function nuevo(ctx) {
    abrirFormulario(ctx, null);
}

export async function refrescar(ctx) {
    if (!document.getElementById('fijos')) return;
    const yo = ++peticion;
    const { data, error } = await supabase.from('suscripciones')
        .select('*')
        .eq('hogar_id', ctx.estado.hogar.id)
        .order('proxima_renovacion');
    const cont = document.getElementById('fijos');
    if (yo !== peticion || !cont) return;
    if (error) {
        cont.innerHTML = `<p class="error">${esc(traducirError(error))}</p>`;
        return;
    }
    todos = data;
    pintarTodo(ctx);
}

// ---------- Filtros ----------

function pintarFiltros(ctx) {
    const cont = document.getElementById('filtros-fijos');
    if (!cont) return;
    const opciones = [
        { valor: 'todos', html: 'Todos' },
        { valor: 'comun', html: `${avatar(ctx, { cuenta_comun: true }, 'mini')} Común` },
        ...ctx.estado.miembros.map((m) => ({
            valor: m.user_id,
            html: `${avatar(ctx, { pagado_por: m.user_id }, 'mini')} ${esc(m.nombre_mostrar)}`,
        })),
    ];
    cont.innerHTML = opciones.map((o) =>
        `<button class="filtro ${filtro.quien === o.valor ? 'activo' : ''}" data-quien="${o.valor}"
                 aria-pressed="${filtro.quien === o.valor}">${o.html}</button>`).join('');
    cont.querySelectorAll('.filtro').forEach((b) => {
        b.onclick = () => {
            filtro.quien = b.dataset.quien;
            pintarFiltros(ctx);
            pintarTodo(ctx);
        };
    });
}

// Categorías que tienen algún fijo, con cuántos hay de cada una
function pintarSelectorCat(ctx) {
    const sel = document.getElementById('filtro-cat-fijos');
    if (!sel) return;
    const cuenta = new Map();
    for (const s of todos) cuenta.set(s.categoria_id ?? 'sin', (cuenta.get(s.categoria_id ?? 'sin') ?? 0) + 1);
    const cats = ctx.estado.categorias.filter((c) => cuenta.has(c.id))
        .sort((a, b) => cuenta.get(b.id) - cuenta.get(a.id));
    sel.innerHTML = `
        <option value="todas">Todas las categorías</option>
        ${cats.map((c) => `<option value="${c.id}">${esc(c.icono ?? '')} ${esc(c.nombre)} (${cuenta.get(c.id)})</option>`).join('')}
        ${cuenta.has('sin') ? `<option value="sin">Sin categoría (${cuenta.get('sin')})</option>` : ''}`;
    if (![...sel.options].some((o) => o.value === filtro.cat)) filtro.cat = 'todas';
    sel.value = filtro.cat;
    sel.classList.toggle('activo', filtro.cat !== 'todas');
    sel.hidden = !todos.length;
}

function filtrados() {
    return todos.filter((s) =>
        (filtro.quien === 'todos'
            || (filtro.quien === 'comun' ? s.cuenta_comun : !s.cuenta_comun && s.pagado_por === filtro.quien))
        && (filtro.cat === 'todas' || (filtro.cat === 'sin' ? !s.categoria_id : s.categoria_id === filtro.cat)));
}

function pintarTodo(ctx) {
    const cont = document.getElementById('fijos');
    if (!cont) return;
    pintarSelectorCat(ctx);
    document.getElementById('filtros-fijos').hidden = !todos.length;
    pintar(ctx, cont, filtrados());
}

// ---------- Lista ----------

const diasHasta = (iso) => Math.round((deISO(iso) - deISO(hoyISO())) / 864e5);

function textoCuando(s) {
    const d = diasHasta(s.proxima_renovacion);
    const fecha = fmtFecha.format(deISO(s.proxima_renovacion)).replace('.', '');
    if (d < 0) return { texto: `Pendiente desde el ${fecha}`, urgente: true };
    if (d === 0) return { texto: 'Toca hoy', urgente: true };
    if (d === 1) return { texto: 'Toca mañana', urgente: true };
    return { texto: `${fecha} · en ${d} días`, urgente: d <= 3 };
}

function pintar(ctx, cont, subs) {
    const hayFiltro = filtro.quien !== 'todos' || filtro.cat !== 'todas';
    if (!todos.length) {
        cont.innerHTML = `<div class="tarjeta">${vacio('🔁', 'Aún no hay gastos fijos',
            'Añade el alquiler, Netflix, el gimnasio… y apunta cada pago con un toque.')}</div>`;
        return;
    }
    if (!subs.length) {
        cont.innerHTML = `<div class="tarjeta">${vacio('🔍', 'Ningún gasto fijo coincide con el filtro')}
            <p class="centrado"><button class="boton secundario" id="quitar-filtros">Quitar filtros</button></p></div>`;
        cont.querySelector('#quitar-filtros').onclick = () => {
            Object.assign(filtro, { quien: 'todos', cat: 'todas' });
            pintarFiltros(ctx);
            pintarTodo(ctx);
        };
        return;
    }
    const activos = subs.filter((s) => s.activa);
    const pausados = subs.filter((s) => !s.activa);
    const mensual = activos.reduce((t, s) => t + Number(s.importe_mensual), 0);
    const comun = activos.filter((s) => s.cuenta_comun).reduce((t, s) => t + Number(s.importe_mensual), 0);
    const cats = new Map(ctx.estado.categorias.map((c) => [c.id, c]));

    const tarjeta = (s) => {
        const cat = cats.get(s.categoria_id);
        const cuando = textoCuando(s);
        const p = PERIODOS[s.periodicidad];
        return `
        <article class="fijo ${s.activa ? '' : 'pausado'}" data-id="${s.id}">
            <button class="fila-gasto" data-accion="editar">
                <span class="icono-cat" aria-hidden="true">${esc(cat?.icono ?? '🔁')}</span>
                <span class="fila-texto">
                    <span class="fila-titulo">${esc(s.nombre)}</span>
                    <span class="fila-meta">${esc(p.nombre)} · ${esc(nombrePagador(ctx, s))}</span>
                </span>
                <span class="fila-derecha">
                    <span class="fijo-importe">
                        <span class="importe">${fmtEuro(s.importe)}<small>${p.sufijo}</small></span>
                        ${s.periodicidad !== 'mensual' ? `<small>${fmtEuro(s.importe_mensual)}/mes</small>` : ''}
                    </span>
                    ${avatar(ctx, s, 'mini')}
                </span>
            </button>
            ${s.iban || s.beneficiario ? `
                <div class="fijo-pago">
                    <div style="min-width:0">
                        ${s.beneficiario ? `<div class="suave">${esc(s.beneficiario)}</div>` : ''}
                        ${s.iban ? `<div class="iban">${esc(fmtIban(s.iban))}</div>` : ''}
                    </div>
                    ${s.iban ? `<button class="boton-mini" data-accion="copiar-iban" aria-label="Copiar IBAN de ${esc(s.nombre)}">${icono('copiar', 15)} Copiar</button>` : ''}
                </div>` : ''}
            ${s.activa ? `
                <div class="fijo-pie">
                    <span class="cuando ${cuando.urgente ? 'urgente' : ''}">${icono('calendario', 15)} ${esc(cuando.texto)}</span>
                    <button class="boton-mini primario" data-accion="pagar" aria-label="Registrar pago de ${esc(s.nombre)}">${icono('check', 15)} Registrar pago</button>
                </div>` : ''}
        </article>`;
    };

    cont.innerHTML = `
        <div class="tarjeta destacada">
            <p class="etiqueta-dato">Coste fijo al mes${hayFiltro ? ' · filtrado' : ''}</p>
            <p class="cifra-grande">${fmtEuro(mensual)}</p>
            <p class="suave">${activos.length} activo${activos.length === 1 ? '' : 's'}${comun ? ` · ${fmtEuro(comun)} de la cuenta común` : ''}</p>
        </div>
        <div style="height:1rem"></div>
        <div class="lista-fijos">${activos.map(tarjeta).join('')}</div>
        ${pausados.length ? `
            <p class="centrado" style="margin:1rem 0">
                <button class="boton enlace" id="ver-pausados">${verPausados ? 'Ocultar' : 'Ver'} pausados (${pausados.length})</button>
            </p>
            ${verPausados ? `<div class="lista-fijos">${pausados.map(tarjeta).join('')}</div>` : ''}` : ''}`;

    const porId = new Map(subs.map((s) => [s.id, s]));
    cont.querySelector('#ver-pausados')?.addEventListener('click', () => {
        verPausados = !verPausados;
        pintar(ctx, cont, subs);
    });
    cont.querySelectorAll('[data-accion]').forEach((b) => {
        const s = porId.get(b.closest('.fijo').dataset.id);
        b.addEventListener('click', () => {
            if (b.dataset.accion === 'editar') abrirFormulario(ctx, s);
            if (b.dataset.accion === 'copiar-iban') copiar(s.iban, b);
            if (b.dataset.accion === 'pagar') {
                confirmarEnBoton(b, `¿Apuntar ${fmtEuro(s.importe)}?`, () => registrarPago(ctx, s, b));
            }
        });
    });
}

async function registrarPago(ctx, s, boton) {
    if (!hayConexion()) return toast('No hay conexión.');
    boton.disabled = true;
    ctx.marcarPropio(s.id);
    const { error } = await supabase.rpc('registrar_pago_suscripcion', { p_suscripcion: s.id });
    if (error) {
        boton.disabled = false;
        return toast(traducirError(error));
    }
    toast(`Apuntado: ${s.nombre} · ${fmtEuro(s.importe)}`);
    refrescar(ctx);
}

// ---------- Formulario ----------

async function abrirFormulario(ctx, sub) {
    const { estado } = ctx;
    if (estado.miembros.length < 2) {
        try { await ctx.recargarContexto(); } catch { /* seguimos */ }
    }
    const editar = Boolean(sub);
    const s = sub ?? {
        nombre: '', importe: '', periodicidad: 'mensual', proxima_renovacion: hoyISO(),
        categoria_id: estado.categorias.find((c) => c.nombre === 'Suscripciones')?.id ?? null,
        pagado_por: null, cuenta_comun: true, beneficiario: '', iban: '', notas: '', activa: true,
    };
    const quien = s.cuenta_comun ? 'comun' : (s.pagado_por ?? 'comun');

    const { form, cerrar, fallo } = abrirHoja({
        titulo: editar ? 'Editar gasto fijo' : 'Nuevo gasto fijo',
        cuerpo: `
            <label>Nombre
                <input name="nombre" required maxlength="80" autocomplete="off"
                       placeholder="Alquiler, Netflix, seguro del coche…" value="${esc(s.nombre)}">
            </label>
            <div class="fila">
                <label>Importe (€)
                    <input name="importe" inputmode="decimal" required placeholder="0,00" autocomplete="off"
                           value="${s.importe ? esc(String(s.importe).replace('.', ',')) : ''}">
                </label>
                <label>Próximo pago
                    <input name="proxima" type="date" required value="${esc(s.proxima_renovacion)}">
                </label>
            </div>
            <fieldset><legend>Cada cuánto</legend>
                <div class="segmentado">
                    ${Object.entries(PERIODOS).map(([v, p]) => `
                        <label><input type="radio" name="periodicidad" value="${v}" ${v === s.periodicidad ? 'checked' : ''}>
                            <span>${p.nombre}</span></label>`).join('')}
                </div>
            </fieldset>
            <fieldset><legend>Quién lo paga</legend>${selectorPagador(ctx, quien)}</fieldset>
            <fieldset><legend>Categoría</legend>${selectorCategoria(estado.categorias, s.categoria_id)}</fieldset>
            <details ${s.beneficiario || s.iban ? 'open' : ''}>
                <summary>Datos de pago <span class="opcional">(opcional)</span></summary>
                <div class="formulario">
                    <label>Beneficiario
                        <input name="beneficiario" maxlength="100" autocomplete="off"
                               placeholder="Nombre del casero, empresa…" value="${esc(s.beneficiario ?? '')}">
                    </label>
                    <label>IBAN
                        <input name="iban" autocomplete="off" autocapitalize="characters" spellcheck="false"
                               class="iban" placeholder="ES00 0000 0000 0000 0000 0000" value="${esc(fmtIban(s.iban ?? ''))}">
                    </label>
                </div>
            </details>
            <label><span>Notas <span class="opcional">(opcional)</span></span>
                <textarea name="notas" rows="2" maxlength="500">${esc(s.notas ?? '')}</textarea>
            </label>
            <p class="error" hidden></p>
            <div class="acciones">
                ${editar ? `
                    <button class="boton peligro" type="button" data-accion="borrar" title="Borrar" aria-label="Borrar gasto fijo">${icono('papelera', 18)}</button>
                    <button class="boton secundario" type="button" data-accion="pausar">
                        ${s.activa ? `${icono('pausa', 16)} Pausar` : `${icono('play', 16)} Reactivar`}</button>` : ''}
                <button class="boton primario" type="submit">${icono('check', 18)} Guardar</button>
            </div>`,
    });
    if (!editar) form.nombre.focus();

    form.iban.addEventListener('blur', () => { form.iban.value = fmtIban(normalizarIban(form.iban.value)); });

    async function guardar(cambios) {
        if (!hayConexion()) { fallo('No hay conexión: no se puede guardar.'); return false; }
        if (sub) ctx.marcarPropio(sub.id);
        const r = editar
            ? await supabase.from('suscripciones').update(cambios).eq('id', sub.id)
            : await supabase.from('suscripciones').insert({ hogar_id: estado.hogar.id, ...cambios });
        if (r.error) { fallo(traducirError(r.error)); return false; }
        cerrar();
        refrescar(ctx);
        return true;
    }

    form.querySelector('[data-accion=pausar]')?.addEventListener('click', async () => {
        if (await guardar({ activa: !s.activa })) toast(s.activa ? `${s.nombre}: pausado` : `${s.nombre}: reactivado`);
    });
    form.querySelector('[data-accion=borrar]')?.addEventListener('click', (ev) => {
        confirmarEnBoton(ev.currentTarget, '¿Borrar? Toca otra vez', async () => {
            if (!hayConexion()) return fallo('No hay conexión: no se puede borrar.');
            const { error } = await supabase.from('suscripciones').delete().eq('id', sub.id);
            if (error) return fallo(traducirError(error));
            cerrar();
            toast(`Borrado: ${sub.nombre} (los pagos ya apuntados se quedan en Gastos)`);
            refrescar(ctx);
        });
    });

    form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        form.querySelector('.error').hidden = true;
        const nombre = form.nombre.value.trim();
        const importe = parseImporte(form.importe.value);
        const proxima = form.proxima.value;
        const iban = normalizarIban(form.iban.value);
        if (!nombre) { form.nombre.focus(); return fallo('Escribe un nombre.'); }
        if (importe === null) { form.importe.focus(); return fallo('El importe no es válido (ej.: 850 o 12,99).'); }
        if (!proxima) return fallo('Elige la fecha del próximo pago.');
        if (iban && !ibanValido(iban)) {
            form.querySelector('details').open = true;
            form.iban.focus();
            return fallo('El IBAN no es correcto. Revisa que no falte ni sobre ningún número.');
        }
        const q = form.querySelector('input[name=quien]:checked')?.value ?? 'comun';

        const boton = form.querySelector('[type=submit]');
        boton.disabled = true;
        await guardar({
            nombre,
            importe,
            periodicidad: form.querySelector('input[name=periodicidad]:checked')?.value ?? 'mensual',
            proxima_renovacion: proxima,
            categoria_id: form.querySelector('input[name=categoria]:checked')?.value || null,
            cuenta_comun: q === 'comun',
            pagado_por: q === 'comun' ? null : q,
            compartida: q === 'comun',
            beneficiario: form.beneficiario.value.trim() || null,
            iban: iban || null,
            notas: form.notas.value.trim() || null,
        });
        boton.disabled = false;
    });
}
