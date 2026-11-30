-- 001 · Permisos de tabla para usuarios con sesión
-- Los proyectos nuevos de Supabase no conceden permisos automáticos sobre las
-- tablas. Sin esto, la app recibe "permission denied". El RLS sigue decidiendo
-- qué filas ve cada uno. (Ya incluido en schema.sql para instalaciones nuevas.)

revoke all on public.hogares, public.miembros_hogar, public.categorias,
              public.suscripciones, public.gastos from anon;
grant select, update                 on public.hogares, public.miembros_hogar to authenticated;
grant select, insert, update, delete on public.categorias, public.suscripciones, public.gastos
                                     to authenticated;

revoke all    on public.v_gastos_mes_categoria, public.v_balance_mes,
                 public.v_suscripciones_activas from anon;
grant  select on public.v_gastos_mes_categoria, public.v_balance_mes,
                 public.v_suscripciones_activas to authenticated;
