-- =====================================================================
-- Gastos de casa — esquema para Supabase (Postgres)
-- Pegar entero en: Supabase > SQL Editor > New query > Run
-- Idea: todo cuelga de un "hogar"; solo sus miembros ven/tocan sus datos (RLS)
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. TABLAS
-- ---------------------------------------------------------------------

create table public.hogares (
    id                 uuid primary key default gen_random_uuid(),
    nombre             text not null,
    codigo_invitacion  text not null unique
                       default upper(substr(md5(random()::text), 1, 6)),
    creado_por         uuid not null references auth.users(id) default auth.uid(),
    creado_en          timestamptz not null default now()
);

create table public.miembros_hogar (
    hogar_id        uuid not null references public.hogares(id) on delete cascade,
    user_id         uuid not null references auth.users(id) on delete cascade,
    nombre_mostrar  text not null,
    rol             text not null default 'miembro' check (rol in ('owner', 'miembro')),
    unido_en        timestamptz not null default now(),
    primary key (hogar_id, user_id)
);

create table public.categorias (
    id        uuid primary key default gen_random_uuid(),
    hogar_id  uuid not null references public.hogares(id) on delete cascade,
    nombre    text not null,
    icono     text,
    color     text,
    unique (hogar_id, nombre)
);

create table public.suscripciones (
    id                  uuid primary key default gen_random_uuid(),
    hogar_id            uuid not null references public.hogares(id) on delete cascade,
    nombre              text not null,
    importe             numeric(10,2) not null check (importe > 0),
    periodicidad        text not null default 'mensual'
                        check (periodicidad in ('semanal', 'mensual', 'trimestral', 'anual')),
    importe_mensual     numeric(10,2) generated always as (
                            round(importe * case periodicidad
                                when 'semanal'    then 52.0 / 12
                                when 'mensual'    then 1
                                when 'trimestral' then 1.0 / 3
                                when 'anual'      then 1.0 / 12
                            end, 2)
                        ) stored,
    proxima_renovacion  date not null,
    -- día del mes "de verdad" (31) aunque proxima_renovacion caiga en un 28/30;
    -- lo mantiene el trigger suscripciones_dia_cobro, la app no necesita tocarlo
    dia_cobro           smallint check (dia_cobro between 1 and 31),
    categoria_id        uuid references public.categorias(id) on delete set null,
    pagado_por          uuid references auth.users(id),   -- null = quien registre el pago
    cuenta_comun        boolean not null default false,   -- true = se paga con la cuenta común
    compartida          boolean not null default true,
    activa              boolean not null default true,
    -- datos para pagar (p. ej. alquiler): solo se guardan y se muestran
    beneficiario        text check (char_length(beneficiario) <= 100),
    iban                text check (iban ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$'),
    notas               text,
    creado_por          uuid references auth.users(id) default auth.uid(),
    creado_en           timestamptz not null default now(),
    actualizado_en      timestamptz not null default now(),
    constraint suscripciones_pagador_chk check (not cuenta_comun or pagado_por is null)
);

create table public.gastos (
    id              uuid primary key default gen_random_uuid(),
    hogar_id        uuid not null references public.hogares(id) on delete cascade,
    fecha           date not null default current_date,
    concepto        text not null,
    importe         numeric(10,2) not null check (importe > 0),
    categoria_id    uuid references public.categorias(id) on delete set null,
    pagado_por      uuid references auth.users(id) default auth.uid(),  -- null = cuenta común
    cuenta_comun    boolean not null default false,
    compartido      boolean not null default true,   -- true = de los dos; false = gasto personal
    suscripcion_id  uuid references public.suscripciones(id) on delete set null,
    notas           text,
    creado_por      uuid references auth.users(id) default auth.uid(),
    creado_en       timestamptz not null default now(),
    actualizado_en  timestamptz not null default now(),
    -- lo paga una persona o la cuenta común, nunca las dos cosas
    constraint gastos_pagador_chk check (cuenta_comun = (pagado_por is null))
);

create index gastos_hogar_fecha_idx        on public.gastos (hogar_id, fecha desc);
create index suscripciones_hogar_renov_idx on public.suscripciones (hogar_id, proxima_renovacion);
create index miembros_user_idx             on public.miembros_hogar (user_id);

-- actualizado_en automático
create or replace function public.set_actualizado_en()
returns trigger language plpgsql set search_path = public as $$
begin
    new.actualizado_en := now();
    return new;
end $$;

create trigger gastos_actualizado        before update on public.gastos
    for each row execute function public.set_actualizado_en();
create trigger suscripciones_actualizado before update on public.suscripciones
    for each row execute function public.set_actualizado_en();

-- dia_cobro: se fija al crear la suscripción y se recalcula solo si alguien
-- cambia a mano la fecha a otro día (no cuando registrar_pago la avanza y
-- la recorta a fin de mes, p. ej. 31 → 28 feb → 31 mar)
create or replace function public.set_dia_cobro()
returns trigger language plpgsql set search_path = public as $$
declare
    v_dia    int := extract(day from new.proxima_renovacion)::int;
    v_ultimo int := extract(day from (date_trunc('month', new.proxima_renovacion)
                                      + interval '1 month - 1 day'))::int;
begin
    if new.dia_cobro is null then
        new.dia_cobro := v_dia;
    elsif tg_op = 'UPDATE'
          and new.proxima_renovacion is distinct from old.proxima_renovacion
          and v_dia <> least(new.dia_cobro, v_ultimo) then
        new.dia_cobro := v_dia;
    end if;
    return new;
end $$;

create trigger suscripciones_dia_cobro before insert or update on public.suscripciones
    for each row execute function public.set_dia_cobro();

-- ---------------------------------------------------------------------
-- 2. HELPER DE PERTENENCIA (security definer para evitar recursión en RLS)
-- ---------------------------------------------------------------------

create or replace function public.es_miembro(p_hogar uuid)
returns boolean
language sql stable security definer set search_path = public as $$
    select exists (
        select 1 from public.miembros_hogar
        where hogar_id = p_hogar and user_id = auth.uid()
    );
$$;

-- ---------------------------------------------------------------------
-- 3. ROW LEVEL SECURITY
-- ---------------------------------------------------------------------

alter table public.hogares        enable row level security;
alter table public.miembros_hogar enable row level security;
alter table public.categorias     enable row level security;
alter table public.suscripciones  enable row level security;
alter table public.gastos         enable row level security;

-- hogares: se crean SOLO vía RPC crear_hogar(); aquí solo ver/renombrar
create policy hogares_select on public.hogares
    for select to authenticated using (public.es_miembro(id));
create policy hogares_update on public.hogares
    for update to authenticated using (public.es_miembro(id)) with check (public.es_miembro(id));

-- miembros: ver a los de tu hogar; cada uno edita su propio nombre; altas vía RPC
create policy miembros_select on public.miembros_hogar
    for select to authenticated using (public.es_miembro(hogar_id));
create policy miembros_update_propio on public.miembros_hogar
    for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- categorias / suscripciones / gastos: CRUD completo para miembros del hogar
create policy categorias_all on public.categorias
    for all to authenticated
    using (public.es_miembro(hogar_id)) with check (public.es_miembro(hogar_id));

create policy suscripciones_all on public.suscripciones
    for all to authenticated
    using (public.es_miembro(hogar_id)) with check (public.es_miembro(hogar_id));

create policy gastos_all on public.gastos
    for all to authenticated
    using (public.es_miembro(hogar_id)) with check (public.es_miembro(hogar_id));

-- Permisos de tabla: los proyectos nuevos de Supabase ya no los dan solos.
-- anon (sin sesión) no toca nada; authenticated pasa luego por el RLS de arriba.
revoke all on public.hogares, public.miembros_hogar, public.categorias,
              public.suscripciones, public.gastos from anon;
grant select, update                 on public.hogares, public.miembros_hogar to authenticated;
grant select, insert, update, delete on public.categorias, public.suscripciones, public.gastos
                                     to authenticated;

-- ---------------------------------------------------------------------
-- 4. RPCs (llamar desde la app con supabase.rpc('nombre', {...}))
-- ---------------------------------------------------------------------

-- Crea el hogar, te mete como owner y carga categorías por defecto
create or replace function public.crear_hogar(p_nombre text, p_nombre_mostrar text)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
    v_hogar uuid;
begin
    if auth.uid() is null then
        raise exception 'No autenticado';
    end if;

    insert into hogares (nombre, creado_por)
    values (p_nombre, auth.uid())
    returning id into v_hogar;

    insert into miembros_hogar (hogar_id, user_id, nombre_mostrar, rol)
    values (v_hogar, auth.uid(), p_nombre_mostrar, 'owner');

    insert into categorias (hogar_id, nombre, icono)
    select v_hogar, x.nombre, x.icono
    from (values
        ('Casa', '🏠'), ('Supermercado', '🛒'), ('Suscripciones', '🔁'),
        ('Facturas', '💡'), ('Transporte', '🚗'), ('Restaurantes', '🍽️'),
        ('Ocio', '🎉'), ('Salud', '💊'), ('Otros', '📦')
    ) as x(nombre, icono);

    return v_hogar;
end $$;

-- Te une a un hogar existente con su código de invitación (6 caracteres)
create or replace function public.unirse_hogar(p_codigo text, p_nombre_mostrar text)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
    v_hogar uuid;
begin
    if auth.uid() is null then
        raise exception 'No autenticado';
    end if;

    -- for update: bloquea el hogar para que dos altas simultáneas no superen el límite
    select id into v_hogar
    from hogares
    where codigo_invitacion = upper(trim(p_codigo))
    for update;

    if v_hogar is null then
        raise exception 'Código de invitación no válido';
    end if;

    -- ya eres miembro: no hace nada
    if exists (select 1 from miembros_hogar
               where hogar_id = v_hogar and user_id = auth.uid()) then
        return v_hogar;
    end if;

    -- máximo 2 personas por hogar: una vez dentro los dos, el código ya no sirve
    if (select count(*) from miembros_hogar where hogar_id = v_hogar) >= 2 then
        raise exception 'Este hogar ya está completo';
    end if;

    insert into miembros_hogar (hogar_id, user_id, nombre_mostrar, rol)
    values (v_hogar, auth.uid(), p_nombre_mostrar, 'miembro')
    on conflict (hogar_id, user_id) do nothing;

    return v_hogar;
end $$;

-- Registra el pago de una suscripción como gasto y avanza la próxima renovación
-- (security invoker: respeta RLS, solo funciona si eres miembro del hogar)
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
    -- for update: si los dos pulsáis "Registrar pago" a la vez, el segundo espera
    -- y ve ya la fecha avanzada, así no se duplica el gasto del mismo periodo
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
        -- primer día del mes destino, y luego el día de cobro recortado a fin de mes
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

revoke execute on function public.crear_hogar(text, text)              from public, anon;
revoke execute on function public.unirse_hogar(text, text)             from public, anon;
revoke execute on function public.registrar_pago_suscripcion(uuid)     from public, anon;
revoke execute on function public.es_miembro(uuid)                     from public, anon;
grant  execute on function public.crear_hogar(text, text)              to authenticated;
grant  execute on function public.unirse_hogar(text, text)             to authenticated;
grant  execute on function public.registrar_pago_suscripcion(uuid)     to authenticated;
grant  execute on function public.es_miembro(uuid)                     to authenticated;

-- ---------------------------------------------------------------------
-- 5. VISTAS (security_invoker = true → respetan el RLS del que consulta)
-- ---------------------------------------------------------------------

-- Total por mes y categoría
create or replace view public.v_gastos_mes_categoria
with (security_invoker = true) as
select
    g.hogar_id,
    date_trunc('month', g.fecha)::date        as mes,
    c.id                                      as categoria_id,
    coalesce(c.nombre, 'Sin categoría')       as categoria,
    c.icono,
    count(*)                                  as num_gastos,
    sum(g.importe)                            as total
from public.gastos g
left join public.categorias c on c.id = g.categoria_id
group by g.hogar_id, date_trunc('month', g.fecha), c.id, c.nombre, c.icono;

-- Suscripciones activas con días hasta renovar y coste mensual equivalente
create or replace view public.v_suscripciones_activas
with (security_invoker = true) as
select
    s.*,
    (s.proxima_renovacion - current_date) as dias_para_renovar
from public.suscripciones s
where s.activa;

revoke all    on public.v_gastos_mes_categoria,
                 public.v_suscripciones_activas from anon;
grant  select on public.v_gastos_mes_categoria,
                 public.v_suscripciones_activas to authenticated;

-- ---------------------------------------------------------------------
-- 6. REALTIME (la app recibe los cambios del otro al momento)
-- ---------------------------------------------------------------------

alter publication supabase_realtime add table public.gastos;
alter publication supabase_realtime add table public.suscripciones;
alter publication supabase_realtime add table public.categorias;

-- ---------------------------------------------------------------------
-- 7. PING (la GitHub Action lo llama a diario para que Supabase no pause el proyecto)
-- ---------------------------------------------------------------------

create or replace function public.ping()
returns text
language sql stable as $$ select 'ok'::text $$;

revoke execute on function public.ping() from public;
grant  execute on function public.ping() to anon, authenticated;
