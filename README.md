# Gastos de casa

App web para llevar entre dos personas los gastos y suscripciones del hogar, sincronizados en tiempo real.

- **Frontend:** HTML + CSS + JavaScript (módulos ES), sin build. Publicado en GitHub Pages.
- **Backend:** [Supabase](https://supabase.com) (Postgres + Auth + Realtime).

## Estado

- [x] Fase 1: login, crear/unirse a un hogar, gastos y tiempo real
- [x] Fase 2: resumen del mes
- [x] Fase 3: gastos fijos (suscripciones, alquiler… con beneficiario e IBAN opcionales)
- [x] Fase 4: ajustes (nombre, hogar, categorías), app instalable y rediseño

## Configurar Supabase (desde cero)

1. Crea un proyecto en Supabase.
2. En **SQL Editor**, pega `supabase/schema.sql` entero y pulsa **Run**.
   Si el proyecto ya tenía una versión anterior del esquema, ejecuta además las migraciones de `supabase/migraciones/` en orden.
3. En **Authentication → Sign In / Providers → Email**, desactiva *Confirm email*.
4. En **Authentication → URL Configuration**, pon como *Site URL* la de GitHub Pages.
5. Copia la *Project URL* y la clave *publishable* en `js/config.js`.
   **Nunca** pongas la clave *secret* / *service_role* en el código.
6. Cuando estéis registrados los dos, desactiva *Allow new users to sign up* para que nadie más pueda crear cuentas.

## Seguridad

El repositorio es público, pero los datos no: viven en Supabase y cada tabla tiene Row Level Security.
Solo los miembros de un hogar ven sus gastos, y un hogar admite como máximo 2 personas.

Cada gasto lo paga una persona o la cuenta común del hogar (`cuenta_comun = true`, `pagado_por = null`).

## Desarrollo local

Cualquier servidor estático sirve. Por ejemplo:

```
python -m http.server 8000
```

y abrir http://localhost:8000
