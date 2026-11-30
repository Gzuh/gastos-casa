import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// ---------- Auth ----------

const ERRORES_AUTH = {
    'Invalid login credentials': 'Email o contraseña incorrectos.',
    'User already registered': 'Ya existe una cuenta con ese email. Prueba a entrar.',
    'Email not confirmed': 'Falta confirmar el email.',
    'Signups not allowed for this instance': 'El registro de cuentas nuevas está cerrado.',
};

export function traducirError(error) {
    const msg = error?.message ?? String(error);
    if (ERRORES_AUTH[msg]) return ERRORES_AUTH[msg];
    if (/at least 6 characters/i.test(msg)) return 'La contraseña debe tener al menos 6 caracteres.';
    if (/valid email|invalid format/i.test(msg)) return 'El email no es válido.';
    if (/failed to fetch|network/i.test(msg)) return 'No hay conexión con el servidor.';
    return msg;
}

export async function entrar(email, password) {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
}

export async function registrarse(email, password) {
    const { data, error } = await supabase.auth.signUp({ email, password });
    if (error) throw error;
    // Si "Confirm email" está activado en Supabase, no hay sesión todavía
    return { necesitaConfirmar: !data.session };
}

export async function salir() {
    await supabase.auth.signOut();
}

// ---------- Datos del hogar ----------

// Devuelve { hogar, miembros, categorias } o { hogar: null } si aún no tiene hogar
export async function cargarContexto(userId) {
    const { data: mios, error } = await supabase
        .from('miembros_hogar').select('hogar_id').eq('user_id', userId).limit(1);
    if (error) throw error;
    if (!mios.length) return { hogar: null, miembros: [], categorias: [] };

    const hogarId = mios[0].hogar_id;
    const [h, m, c] = await Promise.all([
        supabase.from('hogares').select('id, nombre, codigo_invitacion').eq('id', hogarId).single(),
        supabase.from('miembros_hogar').select('user_id, nombre_mostrar, rol')
            .eq('hogar_id', hogarId).order('unido_en'),
        supabase.from('categorias').select('id, nombre, icono, color')
            .eq('hogar_id', hogarId).order('nombre'),
    ]);
    for (const r of [h, m, c]) if (r.error) throw r.error;
    return { hogar: h.data, miembros: m.data, categorias: c.data };
}
