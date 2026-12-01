-- v6.2.1 · La cantidad para la prueba siempre se refiere a una materia prima: el campo
-- "Materia prima" se habilita también en Nuevo producto, Cambio en la formulación y Cambio en el proceso.
update public.tipos_prueba_prubind
   set campos_registro = array_append(campos_registro, 'materia_prima')
 where codigo in ('producto_nuevo', 'cambio_formulacion', 'cambio_proceso')
   and not ('materia_prima' = any (campos_registro));
