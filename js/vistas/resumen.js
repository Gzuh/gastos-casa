// Resumen del mes: total, de dónde ha salido el dinero, categorías y próximas renovaciones.
// Sin "quién debe a quién": eso lo gestionáis vosotros.
import { supabase, traducirError } from '../supabase.js';
import { esc, fmtEuro, fmtMes, isoFecha, sumarMeses } from '../utils.js';
import { abrirFormulario } from './gastos.js';

const DIAS_RECORDATORIO = 3;
let peticion = 0;

export function render(app, ctx) {
    app.innerHTML = `
        <section class="pantalla con-nav">
            <header class="selector-mes">
                <button class="boton-icono" id="mes-ant" aria-label="Mes anterior">◀</button>
                <h1 id="titulo-mes"></h1>
                <button class="boton-icono" id="mes-sig" aria-label="Mes siguiente">▶</button>
            </header>
            <div id="contenido"><p class="suave centrado">Cargando…</p></div>
        </section>
        <button class="fab" id="nuevo" aria-label="Añadir gasto">+</button>`;

    app.querySelector('#mes-ant').onclick = () => { ctx.estado.mes = sumarMeses(ctx.estado.mes, -1); refrescar(ctx); };
    app.querySelector('#mes-sig').onclick = () => { ctx.estado.mes = sumarMeses(ctx.estado.mes, +1); refrescar(ctx); };
    app.querySelector('#nuevo').onclick = () => abrirFormulario(ctx, null, refrescar);
    refrescar(ctx);
}

export async function refrescar(ctx) {
    if (!document.getElementById('contenido')) return;
    const { estado } = ctx;
    const hogar = estado.hogar.id;
    const desde = isoFecha(estado.mes);
    const hasta = isoFecha(sumarMeses(estado.mes, 1));
    document.getElementById('titulo-mes').textContent = fmtMes(estado.mes);

    const yo = ++peticion;
    const [mes, anterior, ultimo, renovaciones] = await Promise.all([
        supabase.from('gastos').select('importe, categoria_id, pagado_por, cuenta_comun')
            .eq('hogar_id', hogar).gte('fecha', desde).lt('fecha', hasta),
        supabase.from('v_gastos_mes_categoria').select('total')
            .eq('hogar_id', hogar).eq('mes', isoFecha(sumarMeses(estado.mes, -1))),
        supabase.from('gastos').select('creado_en')
            .eq('hogar_id', hogar).order('creado_en', { ascending: false }).limit(1),
        supabase.from('v_suscripciones_activas').select('id, nombre, importe, dias_para_renovar, cuenta_comun')
            .eq('hogar_id', hogar).lte('dias_para_renovar', 7).order('proxima_renovacion'),
    ]);
    const contenido = document.getElementById('contenido');
    if (yo !== peticion || !contenido) return;

    const fallo = [mes, anterior, ultimo, renovaciones].find((r) => r.error);
    if (fallo) {
        contenido.innerHTML = `<p class="error">${esc(traducirError(fallo.error))}</p>`;
        return;
    }

    contenido.innerHTML =
        recordatorio(ultimo.data[0]?.creado_en) +
        bloqueTotal(estado, mes.data, anterior.data) +
        bloquePagadores(ctx, mes.data) +
        bloqueCategorias(estado, mes.data) +
        bloqueRenovaciones(renovaciones.data);
}

// ---------- Bloques ----------

function recordatorio(ultimoCreado) {
    const dias = ultimoCreado ? Math.floor((Date.now() - new Date(ultimoCreado)) / 864e5) : null;
    if (dias === null) {
        return `<div class="aviso">👋 Aún no hay gastos. Pulsa <strong>+</strong> para apuntar el primero.</div>`;
    }
    if (dias < DIAS_RECORDATORIO) return '';
    return `<div class="aviso">⏰ Hace ${dias} días que no apuntáis ningún gasto. ¿Se os ha pasado alguno?</div>`;
}

function bloqueTotal(estado, gastos, anterior) {
    const total = suma(gastos);
    const totalAnt = anterior.reduce((s, r) => s + Number(r.total), 0);
    let comparativa = '';
    if (totalAnt > 0 && total > 0) {
        const pct = Math.round(((total - totalAnt) / totalAnt) * 100);
        const mesAnt = fmtMes(sumarMeses(estado.mes, -1)).split(' ')[0].toLowerCase();
        comparativa = pct === 0
            ? `Igual que en ${mesAnt}`
            : `${pct > 0 ? '▲' : '▼'} ${Math.abs(pct)} % que en ${mesAnt} (${fmtEuro(totalAnt)})`;
    }
    return `
        <div class="tarjeta centrado">
            <p class="suave etiqueta-dato">Total gastado</p>
            <p class="cifra-grande">${fmtEuro(total)}</p>
            <p class="suave">${gastos.length} gasto${gastos.length === 1 ? '' : 's'}${comparativa ? ' · ' + comparativa : ''}</p>
        </div>`;
}

function bloquePagadores(ctx, gastos) {
    if (!gastos.length) return '';
    const total = suma(gastos);
    const filas = [
        { nombre: '🏦 Cuenta común', clase: 'c1', importe: suma(gastos.filter((g) => g.cuenta_comun)) },
        ...ctx.estado.miembros.map((m, i) => ({
            nombre: m.nombre_mostrar,
            clase: i === 0 ? 'c2' : 'c3',
            importe: suma(gastos.filter((g) => !g.cuenta_comun && g.pagado_por === m.user_id)),
        })),
    ];
    return `
        <div class="tarjeta">
            <h2>De dónde ha salido</h2>
            <div class="barra-apilada" role="img" aria-label="Reparto por quién ha pagado">
                ${filas.filter((f) => f.importe > 0).map((f) =>
                    `<span class="${f.clase}" style="width:${(f.importe / total) * 100}%"></span>`).join('')}
            </div>
            <ul class="lista-datos">
                ${filas.map((f) => `
                    <li>
                        <span><i class="punto ${f.clase}"></i>${esc(f.nombre)}</span>
                        <span>${fmtEuro(f.importe)} <small class="suave">${pct(f.importe, total)}</small></span>
                    </li>`).join('')}
            </ul>
        </div>`;
}

function bloqueCategorias(estado, gastos) {
    if (!gastos.length) return '';
    const porCat = new Map();
    for (const g of gastos) porCat.set(g.categoria_id, (porCat.get(g.categoria_id) ?? 0) + Number(g.importe));
    const cats = new Map(estado.categorias.map((c) => [c.id, c]));
    const filas = [...porCat]
        .map(([id, importe]) => ({ cat: cats.get(id), importe }))
        .sort((a, b) => b.importe - a.importe);
    const max = filas[0].importe;
    const total = suma(gastos);
    return `
        <div class="tarjeta">
            <h2>Por categoría</h2>
            <ul class="lista-barras">
                ${filas.map(({ cat, importe }) => `
                    <li>
                        <div class="fila-barra">
                            <span>${esc(cat?.icono ?? '📦')} ${esc(cat?.nombre ?? 'Sin categoría')}</span>
                            <span>${fmtEuro(importe)} <small class="suave">${pct(importe, total)}</small></span>
                        </div>
                        <div class="barra"><span style="width:${(importe / max) * 100}%"></span></div>
                    </li>`).join('')}
            </ul>
        </div>`;
}

function bloqueRenovaciones(subs) {
    if (!subs.length) return '';
    const cuando = (d) => d < 0 ? `vencida hace ${-d} día${d === -1 ? '' : 's'}`
        : d === 0 ? 'hoy' : d === 1 ? 'mañana' : `en ${d} días`;
    return `
        <div class="tarjeta">
            <h2>Próximos pagos fijos</h2>
            <ul class="lista-datos">
                ${subs.map((s) => `
                    <li class="${s.dias_para_renovar <= 3 ? 'urgente' : ''}">
                        <span>${s.cuenta_comun ? '🏦 ' : ''}${esc(s.nombre)}
                            <small class="suave">· ${cuando(s.dias_para_renovar)}</small></span>
                        <span>${fmtEuro(s.importe)}</span>
                    </li>`).join('')}
            </ul>
        </div>`;
}

// ---------- Utilidades ----------

function suma(gastos) {
    return gastos.reduce((s, g) => s + Number(g.importe), 0);
}

function pct(parte, total) {
    return total ? `${Math.round((parte / total) * 100)} %` : '';
}
