import { entrar, registrarse, traducirError } from '../supabase.js';
import { hayConexion } from '../utils.js';

export function render(app) {
    app.innerHTML = `
        <section class="pantalla centrada">
            <div class="logo">🏠</div>
            <h1>Gastos de casa</h1>
            <p class="suave">Entra o crea tu cuenta</p>
            <form id="form-login" class="formulario" novalidate>
                <label>Email
                    <input type="email" name="email" autocomplete="email" required>
                </label>
                <label>Contraseña
                    <input type="password" name="password" autocomplete="current-password" required minlength="6">
                </label>
                <p class="error" id="error" hidden></p>
                <button class="boton primario" type="submit" data-accion="entrar">Entrar</button>
                <button class="boton secundario" type="submit" data-accion="registro">Crear cuenta</button>
            </form>
        </section>`;

    const form = app.querySelector('#form-login');
    const error = app.querySelector('#error');

    form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const accion = ev.submitter?.dataset.accion ?? 'entrar';
        const email = form.email.value.trim();
        const password = form.password.value;
        error.hidden = true;

        if (!email || !password) return mostrar('Rellena el email y la contraseña.');
        if (!hayConexion()) return mostrar('No hay conexión.');

        const botones = form.querySelectorAll('button');
        botones.forEach((b) => (b.disabled = true));
        try {
            if (accion === 'registro') {
                const { necesitaConfirmar } = await registrarse(email, password);
                if (necesitaConfirmar) mostrar('Te hemos enviado un email para confirmar la cuenta.', true);
            } else {
                await entrar(email, password);
            }
            // Si hay sesión, app.js cambia de pantalla solo
        } catch (e) {
            mostrar(traducirError(e));
        } finally {
            botones.forEach((b) => (b.disabled = false));
        }
    });

    function mostrar(texto, ok = false) {
        error.textContent = texto;
        error.classList.toggle('ok', ok);
        error.hidden = false;
    }
}
