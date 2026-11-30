// Resumen del mes: total, de dónde ha salido el dinero, categorías, próximos fijos y últimos gastos.
// Sin "quién debe a quién": eso lo gestionáis vosotros.
import { supabase, traducirError } from '../supabase.js';
import { esc, fmtEuro, fmtMes, isoFecha, sumarMeses, deISO } from '../utils.js';
import { icono } from '../iconos.js';
import { avatar, clasePagador, nombrePagador, cabecera, fab, selectorMes, esqueleto, vacio } from '../ui.js';
import { abrirFormulario, filaGasto, filtrarCategoria } from './gastos.js';

const DIAS_RECORDATORIO = 3;
const MAX_CATEGORIAS = 6;          // el resto, detrás de "Ver todas"
let verTodasCats = false;
const fmtDiaMes = new Intl.DateTimeFormat('es-ES', { day: 'numeric' });
const fmtMesCorto = new Intl.DateTimeFormat('es-ES', { month: 'short' });
let peticion = 0;

export function render(app, ctx) {
    const yo = ctx.estado.miembros.find((m) => m.user_id === ctx.estado.user.id)?.nombre_mostrar ?? '';
    app.innerHTML = `
        <section class="pantalla">
            ${cabecera({ titulo: `Hola, ${esc(yo)} 👋`, subtitulo: 'Así van las cuentas de casa', boton: 'Añadir gasto' })}
            <div class="herramientas">${selectorMes(ctx.estado.mes)}</div>
            <div id="contenido">${esqueleto(1, 150)}<div style="height:1rem"></div>${esqueleto(2, 120)}</div>
        </section>
        ${fab('Añadir gasto')}`;

    const mover = (n) => { ctx.estado.mes = sumarMeses(ctx.estado.mes, n); refrescar(ctx); };
    app.querySelector('#mes-ant').onclick = () => mover(-1);
    app.querySelector('#mes-sig').onclick = () => mover(+1);
    refrescar(ctx);
}

export function nuevo(ctx) {
    abrirFormulario(ctx, null, refrescar);
}

export async function refrescar(ctx) {
    if (!document.getElementById('contenido')) return;
    const { estado } = ctx;
    const hogar = estado.hogar.id;
    document.getElementById('titulo-mes').textContent = fmtMes(estado.mes);

    const yo = ++peticion;
    const [mes, anterior, ultimo, proximos] = await Promise.all([
        supabase.from('gastos').select('*')
            .eq('hogar_id', hogar)
            .gte('fecha', isoFecha(estado.mes)).lt('fecha', isoFecha(sumarMeses(estado.mes, 1)))
            .order('fecha', { ascending: false }).order('creado_en', { ascending: false }),
        supabase.from('v_gastos_mes_categoria').select('total')
            .eq('hogar_id', hogar).eq('mes', isoFecha(sumarMeses(estado.mes, -1))),
        supabase.from('gastos').select('creado_en')
            .eq('hogar_id', hogar).order('creado_en', { ascending: false }).limit(1),
        supabase.from('v_suscripciones_activas')
            .select('id, nombre, importe, proxima_renovacion, dias_para_renovar, cuenta_comun, pagado_por')
            .eq('hogar_id', hogar).lte('dias_para_renovar', 7).order('proxima_renovacion'),
    ]);
    const cont = document.getElementById('contenido');
    if (yo !== peticion || !cont) return;

    const fallo = [mes, anterior, ultimo, proximos].find((r) => r.error);
    if (fallo) {
        cont.innerHTML = `<p class="error">${esc(traducirError(fallo.error))}</p>`;
        return;
    }

    const gastos = mes.data;
    cont.innerHTML = `
        ${recordatorio(ultimo.data[0]?.creado_en)}
        <div class="rejilla dos">
            ${bloqueTotal(estado, gastos, anterior.data)}
            ${gastos.length ? '' : `
                <div class="tarjeta ancho-total">${vacio('🌱', `Aún no hay gastos en ${fmtMes(estado.mes).toLowerCase()}`,
                    'Pulsa <strong>+</strong> para apuntar el primero.')}</div>`}
            <div class="columna">
                ${gastos.length ? bloquePagadores(ctx, gastos) : ''}
                ${bloqueProximos(ctx, proximos.data)}
            </div>
            <div class="columna">
                ${gastos.length ? bloqueCategorias(estado, gastos) + bloqueUltimos(ctx, gastos) : ''}
            </div>
        </div>`;

    cont.querySelector('#ver-todas-cats')?.addEventListener('click', () => {
        verTodasCats = !verTodasCats;
        refrescar(ctx);
    });

    // Pulsar una categoría → Gastos filtrado por ella
    cont.querySelectorAll('.enlace-cat').forEach((li) => {
        const ir = () => { filtrarCategoria(li.dataset.cat || null); location.hash = '#/gastos'; };
        li.onclick = ir;
        li.onkeydown = (ev) => { if (ev.key === 'Enter') ir(); };
    });

    const porId = new Map(gastos.map((g) => [g.id, g]));
    cont.querySelectorAll('.fila-gasto').forEach((b) => {
        b.onclick = () => abrirFormulario(ctx, porId.get(b.dataset.id), refrescar);
    });
}

// ---------- Bloques ----------

function recordatorio(ultimoCreado) {
    if (!ultimoCreado) return '';
    const dias = Math.floor((Date.now() - new Date(ultimoCreado)) / 864e5);
    if (dias < DIAS_RECORDATORIO) return '';
    return `<div class="aviso">${icono('reloj', 22)}
        <span>Hace <strong>${dias} días</strong> que no apuntáis ningún gasto. ¿Se os ha pasado alguno?</span></div>`;
}

function bloqueTotal(estado, gastos, anterior) {
    const total = suma(gastos);
    const totalAnt = anterior.reduce((s, r) => s + Number(r.total), 0);
    const mesAnt = fmtMes(sumarMeses(estado.mes, -1)).split(' ')[0].toLowerCase();
    let chip = '';
    if (totalAnt > 0 && total > 0) {
        const pct = Math.round(((total - totalAnt) / totalAnt) * 100);
        chip = `<span class="chip-dato">${pct === 0 ? '=' : pct > 0 ? '▲' : '▼'} ${Math.abs(pct)} % vs ${mesAnt}</span>`;
    }
    const comun = suma(gastos.filter((g) => g.cuenta_comun));
    return `
        <div class="tarjeta destacada ancho-total">
            <p class="etiqueta-dato">Total gastado · ${esc(fmtMes(estado.mes))}</p>
            <p class="cifra-grande">${fmtEuro(total)}</p>
            <p class="suave" style="display:flex;flex-wrap:wrap;gap:.5rem;align-items:center">
                ${chip}
                <span>${gastos.length} gasto${gastos.length === 1 ? '' : 's'}${comun ? ` · ${fmtEuro(comun)} de la cuenta común` : ''}</span>
            </p>
        </div>`;
}

function bloquePagadores(ctx, gastos) {
    const total = suma(gastos);
    const filas = [
        { g: { cuenta_comun: true }, nombre: 'Cuenta común' },
        ...ctx.estado.miembros.map((m) => ({ g: { pagado_por: m.user_id }, nombre: m.nombre_mostrar })),
    ].map((f) => ({
        ...f,
        clase: clasePagador(ctx, f.g),
        importe: suma(gastos.filter((x) => (f.g.cuenta_comun ? x.cuenta_comun : !x.cuenta_comun && x.pagado_por === f.g.pagado_por))),
    }));
    return `
        <div class="tarjeta">
            <div class="tarjeta-cabecera"><h2>De dónde ha salido</h2></div>
            <div class="barra-apilada" aria-hidden="true">
                ${filas.filter((f) => f.importe > 0).map((f) =>
                    `<span class="${f.clase}-fondo" style="width:${(f.importe / total) * 100}%"></span>`).join('')}
            </div>
            <ul class="leyenda">
                ${filas.map((f) => `
                    <li>${avatar(ctx, f.g)}
                        <span class="nombre">${esc(f.nombre)}</span>
                        <span class="importe">${fmtEuro(f.importe)}</span>
                        <span class="pct">${pct(f.importe, total)}</span>
                    </li>`).join('')}
            </ul>
        </div>`;
}

function bloqueCategorias(estado, gastos) {
    const porCat = new Map();
    for (const g of gastos) porCat.set(g.categoria_id, (porCat.get(g.categoria_id) ?? 0) + Number(g.importe));
    const cats = new Map(estado.categorias.map((c) => [c.id, c]));
    const filas = [...porCat].map(([id, importe]) => ({ cat: cats.get(id), importe })).sort((a, b) => b.importe - a.importe);
    const max = filas[0].importe;
    const total = suma(gastos);
    const visibles = verTodasCats ? filas : filas.slice(0, MAX_CATEGORIAS);
    const resto = filas.length - MAX_CATEGORIAS;
    return `
        <div class="tarjeta">
            <div class="tarjeta-cabecera"><h2>Por categoría</h2></div>
            <ul class="categorias">
                ${visibles.map(({ cat, importe }) => `
                    <li class="enlace-cat" data-cat="${cat?.id ?? ''}" role="link" tabindex="0"
                        title="Ver los gastos de ${esc(cat?.nombre ?? 'Sin categoría')}">
                        <span class="icono-cat" aria-hidden="true">${esc(cat?.icono ?? '📦')}</span>
                        <span class="nombre">${esc(cat?.nombre ?? 'Sin categoría')}
                            <small class="suave">${pct(importe, total)}</small></span>
                        <span class="importe">${fmtEuro(importe)}</span>
                        <div class="barra" aria-hidden="true"><span style="width:${(importe / max) * 100}%"></span></div>
                    </li>`).join('')}
            </ul>
            ${resto > 0 ? `
                <button class="boton enlace ancho" id="ver-todas-cats" aria-expanded="${verTodasCats}">
                    ${verTodasCats ? 'Ver menos' : `Ver todas (${resto} más)`}</button>` : ''}
        </div>`;
}

function bloqueProximos(ctx, subs) {
    const cuando = (d) => d < 0 ? `pendiente desde hace ${-d} día${d === -1 ? '' : 's'}`
        : d === 0 ? 'hoy' : d === 1 ? 'mañana' : `en ${d} días`;
    return `
        <div class="tarjeta">
            <div class="tarjeta-cabecera">
                <h2>Próximos pagos fijos</h2>
                <a class="enlace-ver" href="#/suscripciones">Ver fijos ${icono('derecha', 16)}</a>
            </div>
            ${subs.length ? `
                <ul class="proximos">
                    ${subs.map((s) => `
                        <li class="${s.dias_para_renovar <= 3 ? 'urgente' : ''}">
                            <span class="fecha" aria-hidden="true"><b>${fmtDiaMes.format(deISO(s.proxima_renovacion))}</b>
                                <small>${fmtMesCorto.format(deISO(s.proxima_renovacion)).replace('.', '')}</small></span>
                            <span class="fila-texto">
                                <span class="fila-titulo">${esc(s.nombre)}</span>
                                <span class="fila-meta">${cuando(s.dias_para_renovar)} · ${esc(nombrePagador(ctx, s))}</span>
                            </span>
                            <span class="importe">${fmtEuro(s.importe)}</span>
                            ${avatar(ctx, s, 'mini')}
                        </li>`).join('')}
                </ul>` : '<p class="suave">Nada en los próximos 7 días. 😌</p>'}
        </div>`;
}

function bloqueUltimos(ctx, gastos) {
    const cats = new Map(ctx.estado.categorias.map((c) => [c.id, c]));
    return `
        <div class="tarjeta">
            <div class="tarjeta-cabecera">
                <h2>Últimos gastos</h2>
                <a class="enlace-ver" href="#/gastos">Ver todos ${icono('derecha', 16)}</a>
            </div>
            <ul class="lista">${gastos.slice(0, 5).map((g) => filaGasto(ctx, g, cats, true)).join('')}</ul>
        </div>`;
}

// ---------- Utilidades ----------

function suma(gastos) {
    return gastos.reduce((s, g) => s + Number(g.importe), 0);
}

function pct(parte, total) {
    return total ? `${Math.round((parte / total) * 100)} %` : '';
}
