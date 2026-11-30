import { supabase, traducirError } from '../supabase.js';
import {
    esc, fmtEuro, fmtMes, fmtDia, isoFecha, hoyISO, sumarMeses, parseImporte, hayConexion, toast,
} from '../utils.js';

// ids de los gastos en pantalla (app.js lo usa para avisar de borrados)
export const idsVisibles = new Set();

let peticion = 0; // para descartar respuestas viejas si se cambia rápido de mes

export function render(app, ctx) {
    app.innerHTML = `
        <section class="pantalla con-nav">
            <header class="selector-mes">
                <button class="boton-icono" id="mes-ant" aria-label="Mes anterior">◀</button>
                <h1 id="titulo-mes"></h1>
                <button class="boton-icono" id="mes-sig" aria-label="Mes siguiente">▶</button>
            </header>
            <p class="total-mes" id="total"></p>
            <div id="lista"><p class="suave centrado">Cargando…</p></div>
        </section>
        <button class="fab" id="nuevo" aria-label="Añadir gasto">+</button>`;

    app.querySelector('#mes-ant').onclick = () => cambiarMes(ctx, -1);
    app.querySelector('#mes-sig').onclick = () => cambiarMes(ctx, +1);
    app.querySelector('#nuevo').onclick = () => abrirFormulario(ctx, null);
    refrescar(ctx);
}

function cambiarMes(ctx, n) {
    ctx.estado.mes = sumarMeses(ctx.estado.mes, n);
    refrescar(ctx);
}

export async function refrescar(ctx) {
    const lista = document.getElementById('lista');
    if (!lista) return; // ya no estamos en esta pestaña
    const { estado } = ctx;
    document.getElementById('titulo-mes').textContent = fmtMes(estado.mes);

    const yo = ++peticion;
    const { data, error } = await supabase.from('gastos')
        .select('*')
        .eq('hogar_id', estado.hogar.id)
        .gte('fecha', isoFecha(estado.mes))
        .lt('fecha', isoFecha(sumarMeses(estado.mes, 1)))
        .order('fecha', { ascending: false })
        .order('creado_en', { ascending: false });
    if (yo !== peticion || !document.getElementById('lista')) return;

    if (error) {
        lista.innerHTML = `<p class="error">${esc(traducirError(error))}</p>`;
        return;
    }
    pintarLista(ctx, data);
}

function pintarLista(ctx, gastos) {
    const lista = document.getElementById('lista');
    const total = gastos.reduce((s, g) => s + Number(g.importe), 0);
    document.getElementById('total').textContent =
        gastos.length ? `${fmtEuro(total)} · ${gastos.length} gasto${gastos.length === 1 ? '' : 's'}` : '';

    idsVisibles.clear();
    gastos.forEach((g) => idsVisibles.add(g.id));

    if (!gastos.length) {
        lista.innerHTML = `
            <div class="vacio">
                <div class="vacio-icono">🧾</div>
                <p>No hay gastos este mes.</p>
                <p class="suave">Pulsa <strong>+</strong> para añadir el primero.</p>
            </div>`;
        return;
    }

    // Agrupar por día
    const porDia = new Map();
    for (const g of gastos) {
        if (!porDia.has(g.fecha)) porDia.set(g.fecha, []);
        porDia.get(g.fecha).push(g);
    }

    const cats = new Map(ctx.estado.categorias.map((c) => [c.id, c]));
    lista.innerHTML = [...porDia].map(([dia, items]) => `
        <div class="grupo-dia">
            <h3>${esc(fmtDia(dia))}
                <span>${fmtEuro(items.reduce((s, g) => s + Number(g.importe), 0))}</span></h3>
            <ul class="lista-gastos">
                ${items.map((g) => {
                    const cat = cats.get(g.categoria_id);
                    return `
                    <li><button class="gasto" data-id="${g.id}">
                        <span class="gasto-icono">${esc(cat?.icono ?? '📦')}</span>
                        <span class="gasto-texto">
                            <span class="gasto-concepto">${esc(g.concepto)}</span>
                            <span class="gasto-meta">
                                ${g.cuenta_comun ? '🏦 Cuenta común' : 'Pagó ' + esc(ctx.nombreDe(g.pagado_por))}${cat ? ' · ' + esc(cat.nombre) : ''}
                                ${g.compartido ? '' : '<span class="etiqueta">Personal</span>'}
                            </span>
                        </span>
                        <span class="gasto-importe">${fmtEuro(g.importe)}</span>
                    </button></li>`;
                }).join('')}
            </ul>
        </div>`).join('');

    const porId = new Map(gastos.map((g) => [g.id, g]));
    lista.querySelectorAll('.gasto').forEach((b) => {
        b.onclick = () => abrirFormulario(ctx, porId.get(b.dataset.id));
    });
}

// ---------- Formulario (hoja inferior) ----------

async function abrirFormulario(ctx, gasto) {
    const { estado } = ctx;
    // Si aún no conocemos a la otra persona, recargar por si ya se ha unido
    if (estado.miembros.length < 2) {
        try { await ctx.recargarContexto(); } catch { /* seguimos con lo que hay */ }
    }
    const editar = Boolean(gasto);
    const g = gasto ?? {
        concepto: '', importe: '', fecha: hoyISO(), categoria_id: null,
        pagado_por: estado.user.id, cuenta_comun: false, compartido: true, notas: '',
    };
    const pagador = g.cuenta_comun ? 'comun' : g.pagado_por;

    const velo = document.createElement('div');
    velo.className = 'velo';
    velo.innerHTML = `
        <form class="hoja formulario" novalidate>
            <div class="hoja-asa"></div>
            <h2>${editar ? 'Editar gasto' : 'Nuevo gasto'}</h2>
            <label>Concepto
                <input name="concepto" required maxlength="120" autocomplete="off" value="${esc(g.concepto)}">
            </label>
            <div class="fila">
                <label>Importe (€)
                    <input name="importe" inputmode="decimal" required placeholder="0,00"
                           value="${g.importe ? esc(String(g.importe).replace('.', ',')) : ''}">
                </label>
                <label>Fecha
                    <input name="fecha" type="date" required value="${esc(g.fecha)}">
                </label>
            </div>
            <label>Categoría
                <select name="categoria">
                    <option value="">Sin categoría</option>
                    ${estado.categorias.map((c) => `
                        <option value="${c.id}" ${c.id === g.categoria_id ? 'selected' : ''}>
                            ${esc(c.icono ?? '')} ${esc(c.nombre)}</option>`).join('')}
                </select>
            </label>
            <fieldset>
                <legend>Quién pagó</legend>
                <div class="segmentado">
                    ${estado.miembros.map((m) => `
                        <label><input type="radio" name="pagado_por" value="${m.user_id}"
                            ${m.user_id === pagador ? 'checked' : ''}>
                            <span>${esc(m.nombre_mostrar)}</span></label>`).join('')}
                    <label><input type="radio" name="pagado_por" value="comun"
                        ${pagador === 'comun' ? 'checked' : ''}>
                        <span>🏦 Común</span></label>
                </div>
            </fieldset>
            <fieldset>
                <legend>Tipo</legend>
                <div class="segmentado">
                    <label><input type="radio" name="tipo" value="compartido" ${g.compartido ? 'checked' : ''}>
                        <span>Compartido</span></label>
                    <label><input type="radio" name="tipo" value="personal" ${g.compartido ? '' : 'checked'}>
                        <span>Personal</span></label>
                </div>
            </fieldset>
            <label>Notas
                <textarea name="notas" rows="2" maxlength="500">${esc(g.notas ?? '')}</textarea>
            </label>
            <p class="error" hidden></p>

            <div class="acciones">
                <button class="boton primario" type="submit">Guardar</button>
                <button class="boton secundario" type="button" data-accion="cancelar">Cancelar</button>
                ${editar ? '<button class="boton peligro" type="button" data-accion="borrar">Borrar</button>' : ''}
            </div>
            <div class="confirmar" hidden>
                <p>¿Borrar «${esc(g.concepto)}»? No se puede deshacer.</p>
                <button class="boton peligro" type="button" data-accion="si-borrar">Sí, borrar</button>
                <button class="boton secundario" type="button" data-accion="no-borrar">Cancelar</button>
            </div>
        </form>`;
    document.body.append(velo);
    document.body.classList.add('con-hoja');
    const form = velo.querySelector('form');
    const error = form.querySelector('.error');
    if (!editar) form.concepto.focus();

    const cerrar = () => {
        velo.remove();
        document.body.classList.remove('con-hoja');
        window.removeEventListener('hashchange', cerrar);
    };
    window.addEventListener('hashchange', cerrar);
    velo.addEventListener('click', (ev) => { if (ev.target === velo) cerrar(); });

    const fallo = (texto) => { error.textContent = texto; error.hidden = false; };

    // Lo pagado con la cuenta común es de los dos: marcar "Compartido" al elegirla
    form.addEventListener('change', (ev) => {
        if (ev.target.name === 'pagado_por' && ev.target.value === 'comun') {
            form.querySelector('input[name=tipo][value=compartido]').checked = true;
        }
    });

    form.addEventListener('click', async (ev) => {
        const accion = ev.target.dataset?.accion;
        if (!accion) return;
        const confirmar = form.querySelector('.confirmar');
        const acciones = form.querySelector('.acciones');
        if (accion === 'cancelar') cerrar();
        if (accion === 'borrar') { acciones.hidden = true; confirmar.hidden = false; }
        if (accion === 'no-borrar') { acciones.hidden = false; confirmar.hidden = true; }
        if (accion === 'si-borrar') {
            if (!hayConexion()) return fallo('No hay conexión: no se puede borrar.');
            ev.target.disabled = true;
            ctx.marcarPropio(gasto.id);
            const { error: e } = await supabase.from('gastos').delete().eq('id', gasto.id);
            if (e) { ev.target.disabled = false; return fallo(traducirError(e)); }
            cerrar();
            toast('Gasto borrado');
            refrescar(ctx);
        }
    });

    form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        error.hidden = true;
        const concepto = form.concepto.value.trim();
        const importe = parseImporte(form.importe.value);
        const fecha = form.fecha.value;
        if (!concepto) return fallo('Escribe un concepto.');
        if (importe === null) return fallo('El importe no es válido (ej.: 12,50).');
        if (!fecha) return fallo('Elige una fecha.');
        if (!hayConexion()) return fallo('No hay conexión: no se puede guardar.');

        const quien = form.querySelector('input[name=pagado_por]:checked')?.value ?? estado.user.id;
        const datos = {
            concepto,
            importe,
            fecha,
            categoria_id: form.categoria.value || null,
            cuenta_comun: quien === 'comun',
            pagado_por: quien === 'comun' ? null : quien,
            compartido: form.tipo.value === 'compartido',
            notas: form.notas.value.trim() || null,
        };

        const boton = form.querySelector('[type=submit]');
        boton.disabled = true;
        let resultado;
        if (editar) {
            ctx.marcarPropio(gasto.id);
            resultado = await supabase.from('gastos').update(datos).eq('id', gasto.id);
        } else {
            const id = crypto.randomUUID();
            ctx.marcarPropio(id);
            resultado = await supabase.from('gastos').insert({ id, hogar_id: estado.hogar.id, ...datos });
        }
        boton.disabled = false;
        if (resultado.error) return fallo(traducirError(resultado.error));

        cerrar();
        // Si el gasto es de otro mes, saltar a ese mes para verlo
        const [y, m] = fecha.split('-').map(Number);
        estado.mes = new Date(y, m - 1, 1);
        refrescar(ctx);
    });
}
