import { supabase, traducirError } from '../supabase.js';
import {
    esc, fmtEuro, fmtMes, fmtDia, isoFecha, hoyISO, sumarMeses, parseImporte, hayConexion, toast,
    normalizar, deISO, primerDiaMes,
} from '../utils.js';
import { icono } from '../iconos.js';
import {
    avatar, nombrePagador, selectorPagador, selectorCategoria, cabecera, fab, selectorMes,
    esqueleto, vacio, abrirHoja, confirmarEnBoton,
} from '../ui.js';

// ids de los gastos en pantalla (app.js lo usa para avisar de borrados)
export const idsVisibles = new Set();

let peticion = 0;          // descarta respuestas viejas si se cambia rápido de mes
let datos = [];            // gastos del mes cargados
let global = null;         // resultados de "buscar en todos los meses" (null = modo mes)
let esperaBusqueda = null;
const filtro = { texto: '', quien: 'todos', cat: 'todas' };   // cat: 'todas' | 'sin' | id de categoría

// Para entrar ya filtrado (desde el resumen)
export function filtrarCategoria(id) {
    Object.assign(filtro, { texto: '', quien: 'todos', cat: id ?? 'sin' });
    global = null;
}

export function render(app, ctx) {
    app.innerHTML = `
        <section class="pantalla">
            ${cabecera({ titulo: 'Gastos', subtitulo: '&nbsp;', boton: 'Añadir gasto' })}
            <div class="barra-fija">
                <div class="herramientas">
                    ${selectorMes(ctx.estado.mes)}
                    <div class="buscador" role="search">
                        ${icono('buscar', 18)}
                        <input type="search" id="buscar" placeholder="Buscar concepto, nota o categoría…"
                               aria-label="Buscar gastos" value="${esc(filtro.texto)}" autocomplete="off">
                    </div>
                    <select id="filtro-cat" class="selector-cat" aria-label="Filtrar por categoría"></select>
                </div>
                <div class="filtros" id="filtros" role="group" aria-label="Filtrar por quién pagó"></div>
            </div>
            <div id="lista">${esqueleto(4)}</div>
        </section>
        ${fab('Añadir gasto')}`;

    app.querySelector('#mes-ant').onclick = () => cambiarMes(ctx, -1);
    app.querySelector('#mes-sig').onclick = () => cambiarMes(ctx, +1);
    app.querySelector('#buscar').addEventListener('input', (ev) => {
        filtro.texto = ev.target.value;
        if (global) {
            // En "todos los meses", repetir la búsqueda al dejar de escribir
            clearTimeout(esperaBusqueda);
            if (normalizar(filtro.texto).length < 2) { global = null; pintarLista(ctx); return; }
            esperaBusqueda = setTimeout(() => buscarEnTodo(ctx), 350);
        } else {
            pintarLista(ctx);
        }
    });
    app.querySelector('#filtro-cat').addEventListener('change', (ev) => {
        filtro.cat = ev.target.value;
        pintarLista(ctx);
    });
    pintarFiltros(ctx);
    pintarSelectorCat(ctx);
    refrescar(ctx);
}

export function nuevo(ctx) {
    abrirFormulario(ctx, null);
}

function cambiarMes(ctx, n) {
    global = null;
    ctx.estado.mes = sumarMeses(ctx.estado.mes, n);
    document.getElementById('titulo-mes').textContent = fmtMes(ctx.estado.mes);
    document.getElementById('lista').innerHTML = esqueleto(4);
    refrescar(ctx);
}

export async function refrescar(ctx) {
    if (!document.getElementById('lista')) return; // ya no estamos en esta pestaña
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
        document.getElementById('lista').innerHTML = `<p class="error">${esc(traducirError(error))}</p>`;
        return;
    }
    datos = data;
    if (global) return buscarEnTodo(ctx);   // un cambio en tiempo real: rehacer la búsqueda
    pintarLista(ctx);
}

// Búsqueda en todos los meses (en el servidor, por concepto o notas)
async function buscarEnTodo(ctx) {
    // fuera los caracteres con significado especial en el filtro de Supabase
    const texto = filtro.texto.replace(/[%_*,()\\.:]/g, ' ').trim();
    if (texto.length < 2) { global = null; return pintarLista(ctx); }
    const lista = document.getElementById('lista');
    if (!global) lista.innerHTML = esqueleto(4);
    const yo = ++peticion;
    const patron = `%${texto}%`;
    // Igual que en el mes: también las categorías cuyo nombre contiene el texto
    const idsCat = ctx.estado.categorias.filter((c) => normalizar(c.nombre).includes(normalizar(texto))).map((c) => c.id);
    const condiciones = [`concepto.ilike.${patron}`, `notas.ilike.${patron}`];
    if (idsCat.length) condiciones.push(`categoria_id.in.(${idsCat.join(',')})`);
    const { data, error } = await supabase.from('gastos')
        .select('*')
        .eq('hogar_id', ctx.estado.hogar.id)
        .or(condiciones.join(','))
        .order('fecha', { ascending: false })
        .limit(300);
    if (yo !== peticion || !document.getElementById('lista')) return;
    if (error) {
        lista.innerHTML = `<p class="error" role="alert">${esc(traducirError(error))}</p>`;
        return;
    }
    global = data;
    pintarLista(ctx);
}

// ---------- Filtros ----------

function pintarFiltros(ctx) {
    const cont = document.getElementById('filtros');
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
            pintarLista(ctx);
        };
    });
}

// Desplegable de categorías con cuántos gastos tiene cada una este mes
function pintarSelectorCat(ctx) {
    const sel = document.getElementById('filtro-cat');
    if (!sel) return;
    const cuenta = new Map();
    for (const g of global ?? datos) cuenta.set(g.categoria_id ?? 'sin', (cuenta.get(g.categoria_id ?? 'sin') ?? 0) + 1);
    const n = (k) => (cuenta.get(k) ? ` (${cuenta.get(k)})` : '');
    const cats = [...ctx.estado.categorias].sort((a, b) => (cuenta.get(b.id) ?? 0) - (cuenta.get(a.id) ?? 0));
    sel.innerHTML = `
        <option value="todas">Todas las categorías</option>
        ${cats.map((c) => `<option value="${c.id}">${esc(c.icono ?? '')} ${esc(c.nombre)}${n(c.id)}</option>`).join('')}
        <option value="sin">Sin categoría${n('sin')}</option>`;
    // Si la categoría elegida ya no existe, volver a "todas"
    if (![...sel.options].some((o) => o.value === filtro.cat)) filtro.cat = 'todas';
    sel.value = filtro.cat;
    sel.classList.toggle('activo', filtro.cat !== 'todas');
}

function filtrados(ctx) {
    const texto = normalizar(filtro.texto);
    const nombreCat = new Map(ctx.estado.categorias.map((c) => [c.id, normalizar(c.nombre)]));
    return (global ?? datos).filter((g) =>
        (filtro.quien === 'todos'
            || (filtro.quien === 'comun' ? g.cuenta_comun : !g.cuenta_comun && g.pagado_por === filtro.quien))
        && (filtro.cat === 'todas' || (filtro.cat === 'sin' ? !g.categoria_id : g.categoria_id === filtro.cat))
        // en "todos los meses" el servidor ya ha buscado el texto
        && (global || !texto || normalizar(g.concepto).includes(texto) || normalizar(g.notas).includes(texto)
            || (nombreCat.get(g.categoria_id) ?? '').includes(texto)));
}

// ---------- Lista ----------

function pintarLista(ctx) {
    const lista = document.getElementById('lista');
    if (!lista) return;
    pintarSelectorCat(ctx);
    const gastos = filtrados(ctx);
    idsVisibles.clear();
    gastos.forEach((g) => idsVisibles.add(g.id));
    const total = gastos.reduce((s, g) => s + Number(g.importe), 0);
    const hayFiltro = filtro.quien !== 'todos' || filtro.cat !== 'todas' || filtro.texto.trim();
    const nGastos = `${gastos.length} gasto${gastos.length === 1 ? '' : 's'}`;
    document.getElementById('subtitulo').textContent = global
        ? `${fmtEuro(total)} en ${nGastos} · todos los meses`
        : datos.length ? `${fmtEuro(total)} en ${nGastos}${hayFiltro ? ' (filtrado)' : ''}` : 'Todo lo que se paga, día a día';
    document.querySelector('.selector-mes')?.classList.toggle('apagado', Boolean(global));

    // Aviso de "todos los meses" o botón para ampliar la búsqueda
    const textoBuscado = filtro.texto.trim();
    const avisoGlobal = global ? `
        <div class="aviso aviso-info">${icono('buscar', 20)}
            <span>Resultados de «${esc(textoBuscado)}» en <strong>todos los meses</strong>${global.length >= 300 ? ' (los 300 más recientes)' : ''}.</span>
            <button class="boton-mini" id="volver-mes">Volver a ${esc(fmtMes(ctx.estado.mes))}</button>
        </div>` : '';
    const botonGlobal = !global && normalizar(textoBuscado).length >= 2 ? `
        <p class="centrado" style="margin:1rem 0">
            <button class="boton secundario" id="buscar-todo">${icono('buscar', 18)} Buscar «${esc(textoBuscado)}» en todos los meses</button>
        </p>` : '';
    const conectar = () => {
        lista.querySelector('#buscar-todo')?.addEventListener('click', () => buscarEnTodo(ctx));
        lista.querySelector('#volver-mes')?.addEventListener('click', () => { global = null; pintarLista(ctx); });
    };

    if (!global && !datos.length) {
        lista.innerHTML = vacio('🧾', `Sin gastos en ${fmtMes(ctx.estado.mes).toLowerCase()}`,
            'Pulsa <strong>+</strong> (o la tecla <strong>N</strong>) para apuntar el primero.');
        return;
    }
    if (!gastos.length) {
        lista.innerHTML = avisoGlobal + vacio('🔍', global ? 'Nada coincide en ningún mes' : 'Nada coincide con el filtro')
            + '<p class="centrado"><button class="boton secundario" id="quitar-filtros">Quitar filtros</button></p>'
            + botonGlobal;
        lista.querySelector('#quitar-filtros').onclick = () => {
            Object.assign(filtro, { texto: '', quien: 'todos', cat: 'todas' });
            global = null;
            document.getElementById('buscar').value = '';
            pintarFiltros(ctx);
            pintarLista(ctx);
        };
        conectar();
        return;
    }

    // Agrupar por día (en el mes) o por mes (en "todos los meses")
    const clave = (g) => (global ? g.fecha.slice(0, 7) : g.fecha);
    const titulo = (k) => (global ? fmtMes(primerDiaMes(deISO(k + '-01'))) : fmtDia(k));
    const grupos = new Map();
    for (const g of gastos) {
        if (!grupos.has(clave(g))) grupos.set(clave(g), []);
        grupos.get(clave(g)).push(g);
    }
    const cats = new Map(ctx.estado.categorias.map((c) => [c.id, c]));
    lista.innerHTML = avisoGlobal + [...grupos].map(([k, items]) => `
        <section class="grupo-dia">
            <h2 class="grupo-dia-titulo"><span>${esc(titulo(k))}</span>
                <span class="cifras">${fmtEuro(items.reduce((s, g) => s + Number(g.importe), 0))}</span></h2>
            <ul class="lista">${items.map((g) => filaGasto(ctx, g, cats, Boolean(global))).join('')}</ul>
        </section>`).join('') + botonGlobal;
    conectar();

    const porId = new Map(gastos.map((g) => [g.id, g]));
    lista.querySelectorAll('.fila-gasto').forEach((b) => {
        b.onclick = () => abrirFormulario(ctx, porId.get(b.dataset.id));
    });
}

// Fila de gasto (también la usa el resumen)
export function filaGasto(ctx, g, cats, conFecha = false) {
    const cat = cats.get(g.categoria_id);
    const meta = [
        conFecha ? fmtDia(g.fecha) : null,
        cat ? cat.nombre : 'Sin categoría',
        nombrePagador(ctx, g),
    ].filter(Boolean).map(esc).join(' · ');
    return `
        <li><button class="fila-gasto" data-id="${g.id}">
            <span class="icono-cat" aria-hidden="true">${esc(cat?.icono ?? '📦')}</span>
            <span class="fila-texto">
                <span class="fila-titulo">${esc(g.concepto)}
                    ${g.suscripcion_id ? `<span class="etiqueta">${icono('fijos', 11)} Fijo</span>` : ''}</span>
                <span class="fila-meta">${meta}</span>
            </span>
            <span class="fila-derecha">
                <span class="importe">${fmtEuro(g.importe)}</span>
                ${avatar(ctx, g, 'mini')}
            </span>
        </button></li>`;
}

// ---------- Formulario ----------

// alGuardar: qué refrescar después (la lista de gastos o el resumen)
export async function abrirFormulario(ctx, gasto, alGuardar = refrescar) {
    const { estado } = ctx;
    // Si aún no conocemos a la otra persona, recargar por si ya se ha unido
    if (estado.miembros.length < 2) {
        try { await ctx.recargarContexto(); } catch { /* seguimos con lo que hay */ }
    }
    const editar = Boolean(gasto);
    const g = gasto ?? {
        concepto: '', importe: '', fecha: hoyISO(), categoria_id: null,
        pagado_por: estado.user.id, cuenta_comun: false, notas: '',
    };
    const quien = g.cuenta_comun ? 'comun' : g.pagado_por;

    // Conceptos que se repiten (≥ 2 veces) → sugerencias y categoría automática.
    // Los gastos sueltos (un regalo, una compra puntual) no se sugieren.
    const MIN_REPETICIONES = 2;
    const vistos = new Map();   // concepto en minúsculas → { d: el más reciente, ids }
    const contar = (lista) => {
        for (const d of lista) {
            const clave = d.concepto.trim().toLowerCase();
            const e = vistos.get(clave) ?? { d, ids: new Set() };
            e.ids.add(d.id);
            vistos.set(clave, e);
        }
    };
    contar(datos);
    const conocidos = {
        get: (clave) => { const e = vistos.get(clave); return e && e.ids.size >= MIN_REPETICIONES ? e.d : undefined; },
        values: () => [...vistos.values()].filter((e) => e.ids.size >= MIN_REPETICIONES).map((e) => e.d),
    };

    const { form, cerrar, fallo } = abrirHoja({
        titulo: editar ? 'Editar gasto' : 'Nuevo gasto',
        cuerpo: `
            <div class="importe-grande">
                <input name="importe" inputmode="decimal" required placeholder="0,00" aria-label="Importe en euros"
                       autocomplete="off" value="${g.importe ? esc(String(g.importe).replace('.', ',')) : ''}">
                <span>€</span>
            </div>
            <label>Concepto
                <input name="concepto" required maxlength="120" autocomplete="off"
                       placeholder="Mercadona, luz, cena…" value="${esc(g.concepto)}">
            </label>
            <div class="sugerencias" id="sugerencias" hidden aria-label="Conceptos usados antes"></div>
            <fieldset><legend>Categoría</legend>${selectorCategoria(estado.categorias, g.categoria_id)}</fieldset>
            <fieldset><legend>Quién pagó</legend>${selectorPagador(ctx, quien)}</fieldset>
            <label>Fecha
                <span class="fila-fecha">
                    <input name="fecha" type="date" required value="${esc(g.fecha)}">
                    <button type="button" class="boton-mini" data-fecha="0">Hoy</button>
                    <button type="button" class="boton-mini" data-fecha="1">Ayer</button>
                </span>
            </label>
            <label><span>Notas <span class="opcional">(opcional)</span></span>
                <textarea name="notas" rows="2" maxlength="500">${esc(g.notas ?? '')}</textarea>
            </label>
            <p class="error" hidden></p>
            <div class="acciones">
                ${editar ? `<button class="boton peligro" type="button" data-accion="borrar">${icono('papelera', 18)} Borrar</button>` : ''}
                <button class="boton primario" type="submit">${icono('check', 18)} Guardar</button>
            </div>`,
    });
    if (!editar) form.importe.focus();

    // Completar sugerencias con los últimos gastos de cualquier mes (sin bloquear)
    supabase.from('gastos').select('id, concepto, categoria_id, pagado_por, cuenta_comun')
        .eq('hogar_id', estado.hogar.id).order('creado_en', { ascending: false }).limit(300)
        .then(({ data }) => contar(data ?? []));

    // Atajos de fecha
    form.querySelectorAll('[data-fecha]').forEach((b) => {
        b.onclick = () => { form.fecha.value = isoFecha(new Date(Date.now() - Number(b.dataset.fecha) * 864e5)); };
    });

    // Si el concepto ya se usó, proponer su categoría y quién lo pagó (solo al crear)
    const aplicarPrevio = () => {
        const previo = conocidos.get(form.concepto.value.trim().toLowerCase());
        if (!previo || editar) return;
        const cat = form.querySelector(`input[name=categoria][value="${previo.categoria_id ?? ''}"]`);
        if (cat) cat.checked = true;
        const valor = previo.cuenta_comun ? 'comun' : previo.pagado_por;
        const pag = form.querySelector(`input[name=quien][value="${valor}"]`);
        if (pag) pag.checked = true;
    };
    form.concepto.addEventListener('change', aplicarPrevio);

    // Sugerencias propias (no <datalist>: en Android salían todas nada más tocar el campo).
    // Solo a partir de 2 letras, como mucho 4, y nunca la que ya está escrita entera.
    const caja = form.querySelector('#sugerencias');
    const sinTildes = (s) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
    form.concepto.addEventListener('input', () => {
        const texto = sinTildes(form.concepto.value.trim());
        const opciones = texto.length < 2 ? [] : conocidos.values()
            .filter((d) => sinTildes(d.concepto) !== texto && sinTildes(d.concepto).includes(texto))
            .sort((a, b) => sinTildes(b.concepto).startsWith(texto) - sinTildes(a.concepto).startsWith(texto))
            .slice(0, 4);
        caja.hidden = !opciones.length;
        caja.innerHTML = opciones.map((d) =>
            `<button type="button" class="boton-mini" data-concepto="${esc(d.concepto)}">${esc(d.concepto)}</button>`).join('');
        caja.querySelectorAll('[data-concepto]').forEach((b) => {
            b.onclick = () => {
                form.concepto.value = b.dataset.concepto;
                caja.hidden = true;
                aplicarPrevio();
            };
        });
    });

    form.querySelector('[data-accion=borrar]')?.addEventListener('click', (ev) => {
        confirmarEnBoton(ev.currentTarget, '¿Seguro? Toca otra vez', async () => {
            if (!hayConexion()) return fallo('No hay conexión: no se puede borrar.');
            ctx.marcarPropio(gasto.id);
            const { error } = await supabase.from('gastos').delete().eq('id', gasto.id);
            if (error) return fallo(traducirError(error));
            cerrar();
            toast(`Borrado: ${gasto.concepto}`);
            alGuardar(ctx);
        });
    });

    form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        form.querySelector('.error').hidden = true;
        const importe = parseImporte(form.importe.value);
        const concepto = form.concepto.value.trim();
        const fecha = form.fecha.value;
        if (importe === null) { form.importe.focus(); return fallo('Escribe un importe válido (ej.: 12,50).'); }
        if (!concepto) { form.concepto.focus(); return fallo('Escribe un concepto.'); }
        if (!fecha) return fallo('Elige una fecha.');
        if (!hayConexion()) return fallo('No hay conexión: no se puede guardar.');

        const q = form.querySelector('input[name=quien]:checked')?.value ?? estado.user.id;
        const cambios = {
            concepto,
            importe,
            fecha,
            categoria_id: form.querySelector('input[name=categoria]:checked')?.value || null,
            cuenta_comun: q === 'comun',
            pagado_por: q === 'comun' ? null : q,
            compartido: q === 'comun',   // compartido = cuenta común
            notas: form.notas.value.trim() || null,
        };

        const boton = form.querySelector('[type=submit]');
        boton.disabled = true;
        let r;
        if (editar) {
            ctx.marcarPropio(gasto.id);
            r = await supabase.from('gastos').update(cambios).eq('id', gasto.id);
        } else {
            const id = crypto.randomUUID();
            ctx.marcarPropio(id);
            r = await supabase.from('gastos').insert({ id, hogar_id: estado.hogar.id, ...cambios });
        }
        boton.disabled = false;
        if (r.error) return fallo(traducirError(r.error));

        cerrar();
        toast(editar ? 'Cambios guardados' : `Apuntado: ${concepto} · ${fmtEuro(importe)}`);
        // Si el gasto es de otro mes, saltar a ese mes para verlo
        const [y, m] = fecha.split('-').map(Number);
        estado.mes = new Date(y, m - 1, 1);
        alGuardar(ctx);
    });
}
