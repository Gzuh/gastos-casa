// Versión mínima (fase 1): código de invitación, miembros y cerrar sesión.
// En la fase 4: cambiar mi nombre y gestionar categorías.
import { salir } from '../supabase.js';
import { esc } from '../utils.js';

export function render(app, ctx) {
    const { hogar, miembros, user } = ctx.estado;
    const completo = miembros.length >= 2;
    app.innerHTML = `
        <section class="pantalla con-nav">
            <h1>Ajustes</h1>

            <div class="tarjeta">
                <h2>${esc(hogar.nombre)}</h2>
                <ul class="lista-simple">
                    ${miembros.map((m) => `
                        <li>${esc(m.nombre_mostrar)}${m.user_id === user.id ? ' <span class="suave">(tú)</span>' : ''}</li>`).join('')}
                </ul>
            </div>

            <div class="tarjeta centrado">
                <h2>Código de invitación</h2>
                ${completo
                    ? '<p class="suave">Ya estáis los dos: el hogar está completo y el código no admite a nadie más.</p>'
                    : `<div class="codigo-grande">${esc(hogar.codigo_invitacion)}</div>
                       <p class="suave">Pásaselo a la otra persona para que se una.</p>
                       <button class="boton secundario" id="copiar">Copiar código</button>`}
            </div>

            <div class="tarjeta">
                <p class="suave">Sesión iniciada como ${esc(user.email)}</p>
                <button class="boton peligro" id="salir">Cerrar sesión</button>
            </div>
        </section>`;

    app.querySelector('#salir').onclick = salir;
    app.querySelector('#copiar')?.addEventListener('click', async (ev) => {
        try {
            await navigator.clipboard.writeText(hogar.codigo_invitacion);
            ev.target.textContent = 'Copiado ✓';
        } catch {
            ev.target.textContent = 'No se pudo copiar';
        }
    });
}

export function refrescar(ctx) {
    const app = document.getElementById('app');
    if (ctx.estado.ruta === 'ajustes') render(app, ctx);
}
