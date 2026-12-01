-- v6.3.1 · El tipo de prueba de materia prima se llama "Cambio de materia prima o proveedor".
update public.tipos_prueba_prubind
   set nombre = 'Cambio de materia prima o proveedor',
       descripcion = 'Cambio de una materia prima (otra especificación o una nueva) o de su proveedor.'
 where codigo = 'cambio_proveedor';
