import { supabase, salir, traducirError } from '../supabase.js';
import { esc, hayConexion } from '../utils.js';

export function render(app, ctx) {
    app.innerHTML = `
        <section class="pantalla">
            <h1>Bienvenido 👋</h1>
            <p class="suave">Para empezar, crea vuestro hogar o únete al de la otra persona.</p>

            <form id="crear" class="tarjeta formulario" novalidate>
                <h2>Crear hogar</h2>
                <label>Nombre del hogar
                    <input name="hogar" required maxlength="60" value="Casa">
                </label>
                <label>Tu nombre
                    <input name="nombre" required maxlength="30" autocomplete="given-name">
                </label>
                <p class="error" hidden></p>
                <button class="boton primario" type="submit">Crear hogar</button>
            </form>

            <form id="unirse" class="tarjeta formulario" novalidate>
                <h2>Unirme con código</h2>
                <label>Código de invitación
                    <input name="codigo" required maxlength="6" autocapitalize="characters"
                           autocomplete="off" class="codigo-input" placeholder="A1B2C3">
                </label>
                <label>Tu nombre
                    <input name="nombre" required maxlength="30" autocomplete="given-name">
                </label>
                <p class="error" hidden></p>
                <button class="boton primario" type="submit">Unirme</button>
            </form>

            <button class="boton enlace" id="salir">Cerrar sesión</button>
        </section>`;

    app.querySelector('#salir').onclick = salir;

    enviar(app.querySelector('#crear'), async (f) => {
        const { error } = await supabase.rpc('crear_hogar', {
            p_nombre: f.hogar.value.trim(),
            p_nombre_mostrar: f.nombre.value.trim(),
        });
        if (error) throw error;
        await ctx.recargarContexto();
        mostrarCodigo(app, ctx);
    });

    enviar(app.querySelector('#unirse'), async (f) => {
        const { error } = await supabase.rpc('unirse_hogar', {
            p_codigo: f.codigo.value.trim(),
            p_nombre_mostrar: f.nombre.value.trim(),
        });
        if (error) throw error;
        await ctx.alEntrarEnHogar();
    });
}

// Valida campos obligatorios, bloquea botones y muestra errores
function enviar(form, accion) {
    const error = form.querySelector('.error');
    form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        error.hidden = true;
        const vacio = [...form.querySelectorAll('input[required]')].find((i) => !i.value.trim());
        if (vacio) {
            vacio.focus();
            const campo = vacio.closest('label')?.firstChild.textContent.trim() ?? 'todos los campos';
            return fallo(`Falta rellenar: ${campo}.`);
        }
        if (!hayConexion()) return fallo('No hay conexión.');
        const boton = form.querySelector('button');
        boton.disabled = true;
        try {
            await accion(form);
        } catch (e) {
            fallo(traducirError(e));
        } finally {
            boton.disabled = false;
        }
    });
    function fallo(texto) {
        error.textContent = texto;
        error.hidden = false;
    }
}

function mostrarCodigo(app, ctx) {
    const codigo = ctx.estado.hogar.codigo_invitacion;
    app.innerHTML = `
        <section class="pantalla centrada">
            <h1>¡Hogar creado! 🎉</h1>
            <p>Pásale este código a la otra persona para que se una:</p>
            <div class="codigo-grande">${esc(codigo)}</div>
            <button class="boton secundario" id="copiar">Copiar código</button>
            <p class="suave">También lo tienes siempre en Ajustes.</p>
            <button class="boton primario" id="seguir">Continuar</button>
        </section>`;
    app.querySelector('#copiar').onclick = async (ev) => {
        try {
            await navigator.clipboard.writeText(codigo);
            ev.target.textContent = 'Copiado ✓';
        } catch {
            ev.target.textContent = 'No se pudo copiar';
        }
    };
    app.querySelector('#seguir').onclick = () => ctx.alEntrarEnHogar();
}
