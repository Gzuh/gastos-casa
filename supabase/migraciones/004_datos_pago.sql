-- 004 · Datos de pago en gastos fijos (p. ej. alquiler: casero + IBAN)
-- Solo se guardan y se muestran; la app no hace transferencias.
-- Protegidos por el mismo RLS que el resto: solo los ven los miembros del hogar.
-- (Ya incluido en schema.sql para instalaciones nuevas.)

alter table public.suscripciones
    add column beneficiario text check (char_length(beneficiario) <= 100),
    add column iban         text check (iban ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$');

-- La vista usa s.* → recrearla para que incluya las columnas nuevas
drop view if exists public.v_suscripciones_activas;
create view public.v_suscripciones_activas
with (security_invoker = true) as
select
    s.*,
    (s.proxima_renovacion - current_date) as dias_para_renovar
from public.suscripciones s
where s.activa;
revoke all    on public.v_suscripciones_activas from anon;
grant  select on public.v_suscripciones_activas to authenticated;
