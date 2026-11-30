-- 002 · Pagos con la cuenta común y fuera el balance "quién debe a quién"
--
-- Un gasto lo paga una persona (pagado_por = su id, cuenta_comun = false)
-- o la cuenta bancaria común (pagado_por = null, cuenta_comun = true).
-- (Ya incluido en schema.sql para instalaciones nuevas.)

-- Gastos
alter table public.gastos alter column pagado_por drop not null;
alter table public.gastos add column cuenta_comun boolean not null default false;
alter table public.gastos add constraint gastos_pagador_chk
    check (cuenta_comun = (pagado_por is null));

-- Suscripciones (aquí pagado_por null sin cuenta común = "quien registre el pago")
alter table public.suscripciones add column cuenta_comun boolean not null default false;
alter table public.suscripciones add constraint suscripciones_pagador_chk
    check (not cuenta_comun or pagado_por is null);

-- El balance entre personas no se usa
drop view if exists public.v_balance_mes;

-- La vista usa s.* → hay que recrearla para que incluya cuenta_comun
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

-- Registrar pago: respeta la cuenta común
create or replace function public.registrar_pago_suscripcion(p_suscripcion uuid)
returns uuid
language plpgsql security invoker set search_path = public as $$
declare
    s        suscripciones%rowtype;
    v_gasto  uuid;
    v_meses  int;
    v_base   date;
    v_ultimo int;
    v_nueva  date;
begin
    select * into s from suscripciones where id = p_suscripcion for update;
    if not found then
        raise exception 'Suscripción no encontrada';
    end if;

    insert into gastos (hogar_id, fecha, concepto, importe, categoria_id,
                        pagado_por, cuenta_comun, compartido, suscripcion_id)
    values (s.hogar_id, s.proxima_renovacion, s.nombre, s.importe, s.categoria_id,
            case when s.cuenta_comun then null else coalesce(s.pagado_por, auth.uid()) end,
            s.cuenta_comun, s.compartida, s.id)
    returning id into v_gasto;

    if s.periodicidad = 'semanal' then
        v_nueva := s.proxima_renovacion + 7;
    else
        v_meses := case s.periodicidad
            when 'mensual'    then 1
            when 'trimestral' then 3
            when 'anual'      then 12
        end;
        v_base   := (date_trunc('month', s.proxima_renovacion)
                     + make_interval(months => v_meses))::date;
        v_ultimo := extract(day from (v_base + interval '1 month - 1 day'))::int;
        v_nueva  := v_base + (least(coalesce(s.dia_cobro,
                                             extract(day from s.proxima_renovacion)::int),
                                    v_ultimo) - 1);
    end if;

    update suscripciones
    set proxima_renovacion = v_nueva
    where id = s.id;

    return v_gasto;
end $$;
