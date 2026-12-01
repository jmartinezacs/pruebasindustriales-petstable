-- v6.1.1 · La recepción del material no es un rango: es uno o varios días sueltos
-- (p. ej. "lunes 12/08 y jueves 17/08"). fecha_recepcion conserva el primer día; fecha_recepcion_fin
-- se deja de usar (no se borra).
alter table public.pruebas_prubind add column if not exists fechas_recepcion date[];
comment on column public.pruebas_prubind.fechas_recepcion is 'Días en que se recibe el material para la prueba (uno o varios, sin rango).';
update public.pruebas_prubind set fechas_recepcion = array[fecha_recepcion] where fecha_recepcion is not null and fechas_recepcion is null;

do $$
declare d text := pg_get_viewdef('public.v_pruebas_prubind'::regclass, true);
begin
  if d not like '%fechas_recepcion%' then
    d := regexp_replace(d, 'p\.fecha_recepcion_fin\s+FROM', 'p.fecha_recepcion_fin, p.fechas_recepcion FROM');
    if d not like '%p.fechas_recepcion FROM%' then raise exception 'No se pudo ajustar v_pruebas_prubind'; end if;
    execute 'create or replace view public.v_pruebas_prubind with (security_invoker = true) as ' || d;
  end if;
end $$;
