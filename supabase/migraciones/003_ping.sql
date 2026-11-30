-- 003 · ping() para mantener vivo el proyecto
-- Supabase (plan gratuito) pausa el proyecto tras 7 días sin actividad.
-- Una GitHub Action llama a esta función cada día (.github/workflows/mantener-activo.yml).
-- No lee ninguna tabla: solo responde 'ok'. (Ya incluido en schema.sql.)

create or replace function public.ping()
returns text
language sql stable as $$ select 'ok'::text $$;

revoke execute on function public.ping() from public;
grant  execute on function public.ping() to anon, authenticated;
