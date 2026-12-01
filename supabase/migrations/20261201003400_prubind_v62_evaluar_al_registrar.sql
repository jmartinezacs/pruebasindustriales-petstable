-- v6.2 · El responsable del área puede evaluar cada parámetro (Cumple / No cumple / No se pudo
-- determinar) en el mismo momento en que se registra el dato, o después, mientras la prueba está en
-- proceso. Antes solo se evaluaba con la prueba terminada. El veredicto del área sigue siendo al terminar.
do $$
declare
  d text := pg_get_functiondef('public.prubind_validar_evaluacion()'::regprocedure);
  viejo text := $v$if v.estado not in ('en_evaluacion', 'pendiente_resultados') and not v_dic then
    raise exception 'Los resultados se evalúan cuando la prueba se termina.' using errcode = 'P0001';$v$;
  nuevo text := $n$if v.estado not in ('en_ejecucion', 'en_evaluacion', 'pendiente_resultados') and not v_dic then
    raise exception 'Los resultados se evalúan cuando la prueba ya inició.' using errcode = 'P0001';$n$;
begin
  if position(nuevo in d) > 0 then return; end if;
  if position(viejo in d) = 0 then raise exception 'No se encontró la regla de estado en prubind_validar_evaluacion'; end if;
  execute replace(d, viejo, nuevo);
end $$;
