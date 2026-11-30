// Gastos fijos: alquiler, suscripciones, seguros… (tabla "suscripciones")
import { supabase, traducirError } from '../supabase.js';
import {
    esc, fmtEuro, hoyISO, deISO, parseImporte, hayConexion, toast,
    normalizarIban, ibanValido, fmtIban, copiar,
} from '../utils.js';

const PERIODOS = {
    semanal: { nombre: 'Semanal', sufijo: '/semana' },
    mensual: { nombre: 'Mensual', sufijo: '/mes' },
    trimestral: { nombre: 'Trimestral', sufijo: '/trimestre' },
    anual: { nombre: 'Anual', sufijo: '/año' },
};
const fmtFecha = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short' });

let peticion = 0;
let verPausadas = false;

export function render(app, ctx) {
    app.innerHTML = `
        <section class="pantalla con-nav">
            <h1>Gastos fijos</h1>
            <p class="suave">Alquiler, suscripciones, seguros…</p>
            <div id="fijos"><p class="suave centrado">Cargando…</p></div>
        </section>
        <button class="fab" id="nuevo" aria-label="Añadir gasto fijo">+</button>`;
    app.querySelector('#nuevo').onclick = () => abrirFormulario(ctx, null);
    refrescar(ctx);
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
    pintar(ctx, cont, data);
}

// ---------- Lista ----------

function diasHasta(iso) {
    return Math.round((deISO(iso) - deISO(hoyISO())) / 864e5);
}

function textoRenovacion(s) {
    const d = diasHasta(s.proxima_renovacion);
    const fecha = fmtFecha.format(deISO(s.proxima_renovacion));
    if (d < 0) return { texto: `Pendiente desde el ${fecha}`, clase: 'urgente' };
    if (d === 0) return { texto: 'Toca hoy', clase: 'urgente' };
    if (d === 1) return { texto: 'Toca mañana', clase: 'urgente' };
    return { texto: `${fecha} · en ${d} días`, clase: d <= 3 ? 'urgente' : '' };
}

function pagador(ctx, s) {
    if (s.cuenta_comun) return '🏦 Cuenta común';
    if (!s.pagado_por) return 'Quien lo registre';
    return 'Paga ' + ctx.nombreDe(s.pagado_por);
}

function pintar(ctx, cont, subs) {
    const activas = subs.filter((s) => s.activa);
    const pausadas = subs.filter((s) => !s.activa);
    const mensual = activas.reduce((t, s) => t + Number(s.importe_mensual), 0);
    const comun = activas.filter((s) => s.cuenta_comun).reduce((t, s) => t + Number(s.importe_mensual), 0);

    if (!subs.length) {
        cont.innerHTML = `
            <div class="vacio">
                <div class="vacio-icono">🔁</div>
                <p>Aún no hay gastos fijos.</p>
                <p class="suave">Pulsa <strong>+</strong> para añadir el alquiler, Netflix, el gimnasio…</p>
            </div>`;
        return;
    }

    const cats = new Map(ctx.estado.categorias.map((c) => [c.id, c]));
    const tarjeta = (s) => {
        const cat = cats.get(s.categoria_id);
        const ren = textoRenovacion(s);
        const p = PERIODOS[s.periodicidad];
        return `
        <article class="fijo ${s.activa ? '' : 'pausado'}" data-id="${s.id}">
            <button class="fijo-cabecera" data-accion="editar">
                <span class="gasto-icono">${esc(cat?.icono ?? '🔁')}</span>
                <span class="gasto-texto">
                    <span class="gasto-concepto">${esc(s.nombre)}</span>
                    <span class="gasto-meta">${pagador(ctx, s)}</span>
                </span>
                <span class="fijo-importe">
                    <strong>${fmtEuro(s.importe)}</strong><small>${p.sufijo}</small>
                    ${s.periodicidad !== 'mensual' ? `<small class="suave">${fmtEuro(s.importe_mensual)}/mes</small>` : ''}
                </span>
            </button>
            ${s.iban || s.beneficiario ? `
                <div class="fijo-pago">
                    <div>
                        ${s.beneficiario ? `<div class="suave">${esc(s.beneficiario)}</div>` : ''}
                        ${s.iban ? `<div class="iban">${esc(fmtIban(s.iban))}</div>` : ''}
                    </div>
                    ${s.iban ? '<button class="boton-mini" data-accion="copiar-iban">Copiar IBAN</button>' : ''}
                </div>` : ''}
            ${s.activa ? `
                <div class="fijo-pie">
                    <span class="${ren.clase}">${esc(ren.texto)}</span>
                    <button class="boton-mini primario" data-accion="pagar">Registrar pago</button>
                </div>` : ''}
        </article>`;
    };

    cont.innerHTML = `
        <div class="tarjeta centrado">
            <p class="suave etiqueta-dato">Coste fijo al mes</p>
            <p class="cifra-grande">${fmtEuro(mensual)}</p>
            <p class="suave">${activas.length} activo${activas.length === 1 ? '' : 's'}${comun ? ` · ${fmtEuro(comun)} de la cuenta común` : ''}</p>
        </div>
        <div class="lista-fijos">${activas.map(tarjeta).join('')}</div>
        ${pausadas.length ? `
            <button class="boton enlace" id="ver-pausadas">
                ${verPausadas ? 'Ocultar' : 'Ver'} pausados (${pausadas.length})</button>
            ${verPausadas ? `<div class="lista-fijos">${pausadas.map(tarjeta).join('')}</div>` : ''}` : ''}`;

    const porId = new Map(subs.map((s) => [s.id, s]));
    cont.querySelector('#ver-pausadas')?.addEventListener('click', () => {
        verPausadas = !verPausadas;
        pintar(ctx, cont, subs);
    });
    cont.querySelectorAll('[data-accion]').forEach((b) => {
        const s = porId.get(b.closest('.fijo').dataset.id);
        b.addEventListener('click', () => {
            if (b.dataset.accion === 'editar') abrirFormulario(ctx, s);
            if (b.dataset.accion === 'copiar-iban') copiar(s.iban, b);
            if (b.dataset.accion === 'pagar') registrarPago(ctx, s, b);
        });
    });
}

async function registrarPago(ctx, s, boton) {
    if (!hayConexion()) return toast('No hay conexión.');
    // Primer toque: pedir confirmación en el propio botón
    if (!boton.classList.contains('confirmando')) {
        boton.classList.add('confirmando');
        boton.textContent = `¿Apuntar ${fmtEuro(s.importe)}?`;
        setTimeout(() => {
            if (boton.isConnected && boton.classList.contains('confirmando')) {
                boton.classList.remove('confirmando');
                boton.textContent = 'Registrar pago';
            }
        }, 4000);
        return;
    }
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

    const velo = document.createElement('div');
    velo.className = 'velo';
    velo.innerHTML = `
        <form class="hoja formulario" novalidate>
            <div class="hoja-asa"></div>
            <h2>${editar ? 'Editar gasto fijo' : 'Nuevo gasto fijo'}</h2>
            <label>Nombre
                <input name="nombre" required maxlength="80" autocomplete="off"
                       placeholder="Alquiler, Netflix…" value="${esc(s.nombre)}">
            </label>
            <div class="fila">
                <label>Importe (€)
                    <input name="importe" inputmode="decimal" required placeholder="0,00"
                           value="${s.importe ? esc(String(s.importe).replace('.', ',')) : ''}">
                </label>
                <label>Cada cuánto
                    <select name="periodicidad">
                        ${Object.entries(PERIODOS).map(([v, p]) =>
                            `<option value="${v}" ${v === s.periodicidad ? 'selected' : ''}>${p.nombre}</option>`).join('')}
                    </select>
                </label>
            </div>
            <label>Próximo pago
                <input name="proxima" type="date" required value="${esc(s.proxima_renovacion)}">
            </label>
            <label>Categoría
                <select name="categoria">
                    <option value="">Sin categoría</option>
                    ${estado.categorias.map((c) => `
                        <option value="${c.id}" ${c.id === s.categoria_id ? 'selected' : ''}>
                            ${esc(c.icono ?? '')} ${esc(c.nombre)}</option>`).join('')}
                </select>
            </label>
            <fieldset>
                <legend>Quién lo paga</legend>
                <div class="segmentado">
                    ${estado.miembros.map((m) => `
                        <label><input type="radio" name="quien" value="${m.user_id}"
                            ${m.user_id === quien ? 'checked' : ''}>
                            <span>${esc(m.nombre_mostrar)}</span></label>`).join('')}
                    <label><input type="radio" name="quien" value="comun" ${quien === 'comun' ? 'checked' : ''}>
                        <span>🏦 Común</span></label>
                </div>
            </fieldset>

            <details ${s.beneficiario || s.iban ? 'open' : ''}>
                <summary>Datos de pago (opcional)</summary>
                <div class="formulario">
                    <label>Beneficiario
                        <input name="beneficiario" maxlength="100" autocomplete="off"
                               placeholder="Nombre del casero, empresa…" value="${esc(s.beneficiario ?? '')}">
                    </label>
                    <label>IBAN
                        <input name="iban" autocomplete="off" autocapitalize="characters" spellcheck="false"
                               class="iban" placeholder="ES00 0000 0000 0000 0000 0000"
                               value="${esc(fmtIban(s.iban ?? ''))}">
                    </label>
                </div>
            </details>

            <label>Notas
                <textarea name="notas" rows="2" maxlength="500">${esc(s.notas ?? '')}</textarea>
            </label>
            <p class="error" hidden></p>

            <div class="acciones">
                <button class="boton primario" type="submit">Guardar</button>
                <button class="boton secundario" type="button" data-accion="cancelar">Cancelar</button>
                ${editar ? `
                    <button class="boton secundario" type="button" data-accion="pausar">
                        ${s.activa ? '⏸ Pausar' : '▶ Reactivar'}</button>
                    <button class="boton peligro" type="button" data-accion="borrar">Borrar</button>` : ''}
            </div>
            <div class="confirmar" hidden>
                <p>¿Borrar «${esc(s.nombre)}»? Los pagos ya apuntados se quedan en Gastos.</p>
                <button class="boton peligro" type="button" data-accion="si-borrar">Sí, borrar</button>
                <button class="boton secundario" type="button" data-accion="no-borrar">Cancelar</button>
            </div>
        </form>`;
    document.body.append(velo);
    document.body.classList.add('con-hoja');
    const form = velo.querySelector('form');
    const error = form.querySelector('.error');
    if (!editar) form.nombre.focus();

    const cerrar = () => {
        velo.remove();
        document.body.classList.remove('con-hoja');
        window.removeEventListener('hashchange', cerrar);
    };
    window.addEventListener('hashchange', cerrar);
    velo.addEventListener('click', (ev) => { if (ev.target === velo) cerrar(); });
    const fallo = (texto) => { error.textContent = texto; error.hidden = false; };

    // Mostrar el IBAN en bloques de 4 mientras se escribe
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

    form.addEventListener('click', async (ev) => {
        const accion = ev.target.dataset?.accion;
        if (!accion) return;
        const confirmar = form.querySelector('.confirmar');
        const acciones = form.querySelector('.acciones');
        if (accion === 'cancelar') cerrar();
        if (accion === 'pausar') {
            if (await guardar({ activa: !s.activa })) toast(s.activa ? `${s.nombre}: pausado` : `${s.nombre}: reactivado`);
        }
        if (accion === 'borrar') { acciones.hidden = true; confirmar.hidden = false; }
        if (accion === 'no-borrar') { acciones.hidden = false; confirmar.hidden = true; }
        if (accion === 'si-borrar') {
            if (!hayConexion()) return fallo('No hay conexión: no se puede borrar.');
            ev.target.disabled = true;
            const { error: e } = await supabase.from('suscripciones').delete().eq('id', sub.id);
            if (e) { ev.target.disabled = false; return fallo(traducirError(e)); }
            cerrar();
            toast('Gasto fijo borrado');
            refrescar(ctx);
        }
    });

    form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        error.hidden = true;
        const nombre = form.nombre.value.trim();
        const importe = parseImporte(form.importe.value);
        const proxima = form.proxima.value;
        const iban = normalizarIban(form.iban.value);
        if (!nombre) return fallo('Escribe un nombre.');
        if (importe === null) return fallo('El importe no es válido (ej.: 850 o 12,99).');
        if (!proxima) return fallo('Elige la fecha del próximo pago.');
        if (iban && !ibanValido(iban)) {
            form.querySelector('details').open = true;
            return fallo('El IBAN no es correcto. Revisa que no falte ni sobre ningún número.');
        }
        const q = form.querySelector('input[name=quien]:checked')?.value ?? 'comun';

        const boton = form.querySelector('[type=submit]');
        boton.disabled = true;
        await guardar({
            nombre,
            importe,
            periodicidad: form.periodicidad.value,
            proxima_renovacion: proxima,
            categoria_id: form.categoria.value || null,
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
