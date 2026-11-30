import { supabase, salir, traducirError } from '../supabase.js';
import { esc, hayConexion, copiar } from '../utils.js';
import { icono } from '../iconos.js';

export function render(app, ctx) {
    app.innerHTML = `
        <div class="acceso">
            <div class="acceso-caja ancha">
                <div class="marca">
                    <span class="marca-logo">${icono('casa', 32)}</span>
                    <h1>¡Bienvenido!</h1>
                    <p class="suave">Crea vuestro hogar o únete al de la otra persona con su código.</p>
                </div>
                <div class="opciones-bienvenida">
                    <form id="crear" class="tarjeta formulario" novalidate>
                        <h2>🏠 Crear hogar</h2>
                        <label>Nombre del hogar
                            <input name="hogar" required maxlength="60" value="Casa">
                        </label>
                        <label>Tu nombre
                            <input name="nombre" required maxlength="30" autocomplete="given-name">
                        </label>
                        <p class="error" role="alert" hidden></p>
                        <button class="boton primario ancho" type="submit">Crear hogar</button>
                    </form>

                    <form id="unirse" class="tarjeta formulario" novalidate>
                        <h2>🔑 Unirme con código</h2>
                        <label>Código de invitación
                            <input name="codigo" required maxlength="6" autocapitalize="characters" autocomplete="off"
                                   spellcheck="false" class="iban" placeholder="6 caracteres">
                        </label>
                        <label>Tu nombre
                            <input name="nombre" required maxlength="30" autocomplete="given-name">
                        </label>
                        <p class="error" role="alert" hidden></p>
                        <button class="boton primario ancho" type="submit">Unirme</button>
                    </form>
                </div>
                <p class="centrado" style="margin-top:1rem">
                    <button class="boton enlace" id="salir">${icono('salir', 18)} Cerrar sesión</button>
                </p>
            </div>
        </div>`;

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

// Valida obligatorios, bloquea el botón y muestra errores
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
        <div class="acceso">
            <div class="acceso-caja">
                <div class="marca">
                    <span class="marca-logo">${icono('check', 32)}</span>
                    <h1>¡Hogar creado! 🎉</h1>
                    <p class="suave">Pásale este código a la otra persona para que se una.</p>
                </div>
                <div class="tarjeta formulario">
                    <div class="codigo-grande">${esc(codigo)}</div>
                    <button class="boton secundario ancho" id="copiar">${icono('copiar', 18)} Copiar código</button>
                    <button class="boton primario ancho" id="seguir">Empezar ${icono('flecha', 18)}</button>
                    <p class="suave centrado">Lo tienes siempre en Ajustes.</p>
                </div>
            </div>
        </div>`;
    app.querySelector('#copiar').onclick = (ev) => copiar(codigo, ev.currentTarget);
    app.querySelector('#seguir').onclick = () => ctx.alEntrarEnHogar();
}
