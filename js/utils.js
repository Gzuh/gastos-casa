// Formato, fechas y pequeñas utilidades de interfaz

const euro = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });
export const fmtEuro = (n) => euro.format(Number(n) || 0);

// Escapa texto del usuario antes de meterlo en HTML
export function esc(texto) {
    return String(texto ?? '').replace(/[&<>"']/g, (c) => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
}

// ---------- Fechas (siempre en hora local, nunca toISOString) ----------

const dos = (n) => String(n).padStart(2, '0');
export const isoFecha = (d) => `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;
export const hoyISO = () => isoFecha(new Date());
export function deISO(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d);
}
export const primerDiaMes = (d) => new Date(d.getFullYear(), d.getMonth(), 1);
export const sumarMeses = (d, n) => new Date(d.getFullYear(), d.getMonth() + n, 1);

const capitalizar = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const fmtMesIntl = new Intl.DateTimeFormat('es-ES', { month: 'long', year: 'numeric' });
export const fmtMes = (d) => capitalizar(fmtMesIntl.format(d).replace(' de ', ' '));

const fmtDiaIntl = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
export function fmtDia(iso) {
    const hoy = hoyISO();
    const ayer = isoFecha(new Date(Date.now() - 864e5));
    if (iso === hoy) return 'Hoy';
    if (iso === ayer) return 'Ayer';
    return capitalizar(fmtDiaIntl.format(deISO(iso)));
}

// "12,5" / "12.50" / "1.234,56" → 12.5 ; null si no es válido
export function parseImporte(texto) {
    let t = String(texto).trim().replace(/\s|€/g, '');
    if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
    if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
    const n = Number(t);
    return n > 0 && n < 1e8 ? n : null;
}

// ---------- Interfaz ----------

export function toast(mensaje) {
    const caja = document.getElementById('toasts');
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = mensaje;
    caja.append(el);
    setTimeout(() => el.classList.add('saliendo'), 3500);
    setTimeout(() => el.remove(), 4000);
}

export const hayConexion = () => navigator.onLine;
