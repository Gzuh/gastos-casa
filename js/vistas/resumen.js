// Fase 2: resumen del mes y balance
export function render(app) {
    app.innerHTML = `
        <section class="pantalla con-nav centrada">
            <div class="vacio-icono">📊</div>
            <h1>Resumen</h1>
            <p class="suave">Próximamente: totales del mes, cuánto ha salido de cada uno y de la cuenta común, y gasto por categoría.</p>
        </section>`;
}
