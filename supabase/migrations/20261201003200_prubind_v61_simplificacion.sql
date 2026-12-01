-- v6.1 · Pruebas industriales más sencillas (no destructiva: solo agrega y ajusta).
-- 1. Fecha de recepción del material (la conoce Compras al registrar; la fecha de la prueba la
--    pone después el responsable).
-- 2. Al dictaminar Aprobada o Rechazada la prueba queda cerrada (se quita la etapa "Cierre").
-- 3. El tipo "Cambio de proveedor" se presenta como "Materia prima o proveedor" (misma clave).
alter table public.pruebas_prubind add column if not exists fecha_recepcion date;
alter table public.pruebas_prubind add column if not exists fecha_recepcion_fin date;
comment on column public.pruebas_prubind.fecha_recepcion is 'Día (o primer día) en que se recibe el material para la prueba.';
comment on column public.pruebas_prubind.fecha_recepcion_fin is 'Último día de recepción si es un rango; nulo si es un solo día.';

-- Vista: las dos columnas nuevas al final (mismas columnas anteriores y mismo orden)
do $$
declare d text := pg_get_viewdef('public.v_pruebas_prubind'::regclass, true);
begin
  if d not like '%fecha_recepcion%' then
    d := regexp_replace(d, 'p\.fecha_fin\s+FROM', 'p.fecha_fin, p.fecha_recepcion, p.fecha_recepcion_fin FROM');
    if d not like '%p.fecha_recepcion_fin FROM%' then raise exception 'No se pudo ajustar v_pruebas_prubind'; end if;
    execute 'create or replace view public.v_pruebas_prubind with (security_invoker = true) as ' || d;
  end if;
end $$;

-- Cierre automático al emitir el dictamen final
do $$
declare
  d text := pg_get_functiondef('public.prubind_accion(uuid,text,jsonb)'::regprocedure);
  marca text := $m$  when 'nueva_ejecucion' then$m$;
  cierre text := $c$    -- v6.1: Aprobada o Rechazada cierra la prueba en el mismo paso
    if v_dic in ('aprobada', 'rechazada') then
      perform set_config('prubind.rpc', '1', true);
      update public.pruebas_prubind set estado = case when v_dic = 'aprobada' then 'cerrada_aprobada' else 'cerrada_rechazada' end,
             cerrada_por = uid, cerrada_at = now(), disposicion_cierre = v_txt where id = p_prueba;
      perform set_config('prubind.rpc', '', true);
      perform public.prubind_log(p_prueba, 'estado', 'Prueba cerrada con el dictamen.');
    end if;

$c$;
begin
  if d like '%v6.1: Aprobada o Rechazada%' then return; end if;
  if (length(d) - length(replace(d, marca, ''))) / length(marca) <> 1 then raise exception 'No se encontró el punto de cierre en prubind_accion'; end if;
  execute replace(d, marca, cierre || marca);
end $$;

update public.tipos_prueba_prubind
   set nombre = 'Materia prima o proveedor',
       descripcion = 'Materia prima nueva, de otro proveedor o con otra especificación del mismo proveedor.'
 where codigo = 'cambio_proveedor';
