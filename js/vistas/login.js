import { entrar, registrarse, traducirError } from '../supabase.js';
import { hayConexion } from '../utils.js';
import { icono } from '../iconos.js';

let modo = 'entrar'; // 'entrar' | 'registro'

export function render(app) {
    const registro = modo === 'registro';
    app.innerHTML = `
        <div class="acceso">
            <div class="acceso-caja">
                <div class="marca">
                    <span class="marca-logo">${icono('casa', 32)}</span>
                    <h1>Gastos de casa</h1>
                    <p class="suave">Los gastos de casa, juntos y al día.</p>
                </div>
                <form id="form-login" class="tarjeta formulario" novalidate>
                    <div class="segmentado" role="radiogroup" aria-label="¿Qué quieres hacer?">
                        <label><input type="radio" name="modo" value="entrar" ${registro ? '' : 'checked'}><span>Entrar</span></label>
                        <label><input type="radio" name="modo" value="registro" ${registro ? 'checked' : ''}><span>Crear cuenta</span></label>
                    </div>
                    <label>Email
                        <input type="email" name="email" autocomplete="email" required autofocus>
                    </label>
                    <label>Contraseña
                        <input type="password" name="password" required minlength="6"
                               autocomplete="${registro ? 'new-password' : 'current-password'}"
                               ${registro ? 'placeholder="Mínimo 6 caracteres"' : ''}>
                    </label>
                    <p class="error" id="error" role="alert" hidden></p>
                    <button class="boton primario ancho" type="submit">${registro ? 'Crear cuenta' : 'Entrar'}</button>
                </form>
            </div>
        </div>`;

    const form = app.querySelector('#form-login');
    const error = app.querySelector('#error');

    form.addEventListener('change', (ev) => {
        if (ev.target.name !== 'modo') return;
        const email = form.email.value;
        modo = ev.target.value;
        render(app);
        app.querySelector('[name=email]').value = email;
    });

    form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const email = form.email.value.trim();
        const password = form.password.value;
        error.hidden = true;

        if (!email || !password) return mostrar('Rellena el email y la contraseña.');
        if (!hayConexion()) return mostrar('No hay conexión.');

        const boton = form.querySelector('[type=submit]');
        boton.disabled = true;
        try {
            if (registro) {
                const { necesitaConfirmar } = await registrarse(email, password);
                if (necesitaConfirmar) mostrar('Te hemos enviado un email para confirmar la cuenta.', true);
            } else {
                await entrar(email, password);
            }
            // Con sesión, app.js cambia de pantalla solo
        } catch (e) {
            mostrar(traducirError(e));
        } finally {
            boton.disabled = false;
        }
    });

    function mostrar(texto, ok = false) {
        error.textContent = texto;
        error.classList.toggle('ok', ok);
        error.hidden = false;
    }
}
