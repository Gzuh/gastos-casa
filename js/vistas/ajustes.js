// Ajustes: mi nombre, hogar (nombre, miembros, código), categorías, instalar app y sesión
import { supabase, salir, traducirError } from '../supabase.js';
import { esc, toast, copiar, hayConexion } from '../utils.js';
import { icono } from '../iconos.js';
import { avatar, cabecera, confirmarEnBoton } from '../ui.js';

const EMOJIS = ['🏠', '🛒', '🔁', '💡', '🚗', '🍽️', '🎉', '💊', '📦', '🐶', '👶', '🎁', '✈️', '👕', '📚',
    '🏋️', '💻', '📱', '🧹', '🔧', '🌿', '☕', '🍺', '🎬', '💇', '🏥', '🧾', '💶', '⛽', '🚌'];

const errorBonito = (e) => (e?.code === '23505' ? 'Ya hay una categoría con ese nombre.' : traducirError(e));

export function render(app, ctx) {
    const { hogar, miembros, user, categorias } = ctx.estado;
    const yo = miembros.find((m) => m.user_id === user.id);
    const completo = miembros.length >= 2;
    const instalada = matchMedia('(display-mode: standalone)').matches || navigator.standalone;

    app.innerHTML = `
        <section class="pantalla">
            ${cabecera({ titulo: 'Ajustes', subtitulo: 'Tu perfil, el hogar y las categorías' })}
            <div class="ajustes">
                <div class="formulario">
                    <form class="tarjeta formulario" id="form-nombre" novalidate>
                        <h2>Tu perfil</h2>
                        <div class="fila-ajuste">
                            ${avatar(ctx, { pagado_por: user.id }, 'grande')}
                            <label>Tu nombre
                                <input name="nombre" required maxlength="30" value="${esc(yo?.nombre_mostrar ?? '')}">
                            </label>
                            <button class="boton secundario" type="submit">Guardar</button>
                        </div>
                        <p class="suave" style="font-size:.88rem">Sesión iniciada como ${esc(user.email)}</p>
                    </form>

                    <form class="tarjeta formulario" id="form-hogar" novalidate>
                        <h2>Hogar</h2>
                        <div class="fila-ajuste">
                            <label>Nombre del hogar
                                <input name="nombre" required maxlength="60" value="${esc(hogar.nombre)}">
                            </label>
                            <button class="boton secundario" type="submit">Guardar</button>
                        </div>
                        <ul class="miembros">
                            ${miembros.map((m) => `
                                <li>${avatar(ctx, { pagado_por: m.user_id })} ${esc(m.nombre_mostrar)}
                                    ${m.user_id === user.id ? '<span class="suave">(tú)</span>' : ''}</li>`).join('')}
                            <li>${avatar(ctx, { cuenta_comun: true })} Cuenta común</li>
                        </ul>
                        ${completo
                            ? '<p class="suave" style="font-size:.88rem">Ya estáis los dos: el hogar está completo y el código no admite a nadie más.</p>'
                            : `<div>
                                <p class="suave">Código para que se una la otra persona:</p>
                                <div class="codigo-grande">${esc(hogar.codigo_invitacion)}</div>
                                <button class="boton secundario ancho" type="button" id="copiar-codigo">${icono('copiar', 18)} Copiar código</button>
                               </div>`}
                    </form>

                    <div class="tarjeta formulario">
                        <h2>App</h2>
                        ${instalada
                            ? `<p class="suave">${icono('check', 18)} Ya la estás usando como app.</p>`
                            : ctx.estado.instalar
                                ? `<p class="suave">Instálala para abrirla como una app más, sin pestañas del navegador.</p>
                                   <button class="boton primario ancho" id="instalar">${icono('instalar', 18)} Instalar app</button>`
                                : `<p class="suave">Para instalarla: en Chrome o Edge, el icono ${icono('instalar', 16).replace('class="ico"', 'class="ico" style="display:inline;vertical-align:-3px"')}
                                   de la barra de direcciones. En iPhone: Compartir → «Añadir a pantalla de inicio».</p>`}
                        <button class="boton peligro ancho" id="salir">${icono('salir', 18)} Cerrar sesión</button>
                    </div>
                </div>

                <div class="tarjeta formulario" id="cats">
                    <h2>Categorías</h2>
                    <ul class="lista-cats">
                        ${categorias.map((c) => `
                            <li data-id="${c.id}">
                                <input class="emoji" name="icono" value="${esc(c.icono ?? '')}" aria-label="Emoji de ${esc(c.nombre)}">
                                <input name="nombre" value="${esc(c.nombre)}" maxlength="40" aria-label="Nombre de la categoría">
                                <button class="boton-icono plano" type="button" data-borrar title="Borrar categoría" aria-label="Borrar la categoría ${esc(c.nombre)}">${icono('papelera', 18)}</button>
                            </li>`).join('')}
                    </ul>
                    <p class="suave" style="font-size:.85rem">Los cambios se guardan solos al salir del campo.</p>
                    <form id="nueva-cat" class="formulario" novalidate style="border-top:1px solid var(--borde);padding-top:1rem">
                        <h3>Nueva categoría</h3>
                        <div class="lista-cats"><div style="display:flex;gap:.5rem">
                            <input class="emoji" name="icono" value="🏷️" aria-label="Emoji">
                            <input name="nombre" placeholder="Mascotas, Bebé, Regalos…" maxlength="40" aria-label="Nombre">
                            <button class="boton primario" type="submit" aria-label="Añadir categoría">${icono('mas', 18)}</button>
                        </div></div>
                        <div class="sugerencias-emoji">
                            ${EMOJIS.map((e) => `<button type="button" data-emoji="${e}" aria-label="Usar el emoji ${e}">${e}</button>`).join('')}
                        </div>
                    </form>
                </div>
            </div>
        </section>`;

    // Mi nombre
    app.querySelector('#form-nombre').addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const nombre = ev.target.nombre.value.trim();
        if (!nombre) return toast('Escribe tu nombre.');
        await ejecutar(ctx, () => supabase.from('miembros_hogar').update({ nombre_mostrar: nombre })
            .eq('hogar_id', hogar.id).eq('user_id', user.id), 'Nombre guardado');
    });

    // Nombre del hogar
    app.querySelector('#form-hogar').addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const nombre = ev.target.nombre.value.trim();
        if (!nombre) return toast('Escribe un nombre para el hogar.');
        await ejecutar(ctx, () => supabase.from('hogares').update({ nombre }).eq('id', hogar.id), 'Hogar guardado');
    });
    app.querySelector('#copiar-codigo')?.addEventListener('click', (ev) => copiar(hogar.codigo_invitacion, ev.currentTarget));

    // Instalar y salir
    app.querySelector('#instalar')?.addEventListener('click', async () => {
        const aviso = ctx.estado.instalar;
        if (!aviso) return;
        aviso.prompt();
        await aviso.userChoice;
        ctx.estado.instalar = null;
        refrescar(ctx);
    });
    app.querySelector('#salir').onclick = salir;

    // Categorías: editar al salir del campo
    app.querySelectorAll('#cats li[data-id]').forEach((li) => {
        const id = li.dataset.id;
        const cat = categorias.find((c) => c.id === id);
        li.querySelectorAll('input').forEach((input) => {
            input.addEventListener('change', async () => {
                const nombre = li.querySelector('[name=nombre]').value.trim();
                const emoji = li.querySelector('[name=icono]').value.trim();
                if (!nombre) { li.querySelector('[name=nombre]').value = cat.nombre; return toast('El nombre no puede quedar vacío.'); }
                if ([...emoji].length > 4) return toast('Pon solo un emoji.');
                await ejecutar(ctx, () => supabase.from('categorias').update({ nombre, icono: emoji || null }).eq('id', id),
                    'Categoría guardada', errorBonito);
            });
        });
        li.querySelector('[data-borrar]').addEventListener('click', (ev) => {
            confirmarEnBoton(ev.currentTarget, '¿Borrar?', () =>
                ejecutar(ctx, () => supabase.from('categorias').delete().eq('id', id),
                    `Borrada: ${cat.nombre}. Sus gastos quedan sin categoría.`));
        });
    });

    // Nueva categoría
    const nueva = app.querySelector('#nueva-cat');
    nueva.querySelectorAll('[data-emoji]').forEach((b) => {
        b.onclick = () => { nueva.icono.value = b.dataset.emoji; nueva.nombre.focus(); };
    });
    nueva.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const nombre = nueva.nombre.value.trim();
        if (!nombre) { nueva.nombre.focus(); return toast('Escribe el nombre de la categoría.'); }
        await ejecutar(ctx, () => supabase.from('categorias')
            .insert({ hogar_id: hogar.id, nombre, icono: nueva.icono.value.trim() || null }),
            `Añadida: ${nombre}`, errorBonito);
    });
}

// Lanza la operación, recarga los datos del hogar y vuelve a pintar
async function ejecutar(ctx, operacion, mensaje, traducir = traducirError) {
    if (!hayConexion()) return toast('No hay conexión: no se puede guardar.');
    const { error } = await operacion();
    if (error) return toast(traducir(error));
    try { await ctx.recargarContexto(); } catch { /* se verá al recargar */ }
    toast(mensaje);
    refrescar(ctx);
}

export function refrescar(ctx) {
    const app = document.getElementById('app');
    if (ctx.estado.ruta === 'ajustes') render(app, ctx);
}
