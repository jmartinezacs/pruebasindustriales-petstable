// =====================================================================
// Pruebas industriales: lista, registro (etapa 1) y expediente por etapas
// Registro → En proceso → Evaluación (con el veredicto de cada área) → Dictamen e informe.
// Cualquier persona registra la prueba (quien primero tenga conocimiento
// de ella); los parámetros a evaluar los define el responsable de cada área.
// La evidencia se adjunta en cada parámetro al registrar y en el dictamen.
// =====================================================================
import {
  sb, state, esc, icon, toast, errMsg, openModal, confirmDialog, checkForm, formValues, nullIfEmpty, numOrNull, must, mustRow,
  DataTable, paged, sanitizeSearch, debounce, fmtDate, fmtDateTime, fmtQty, pill, estadoPill, prioPill, puedeEn, autoridad,
  getCat, invalidateCat, opciones, ESTADOS_PRUEBA, etapasDe, CERRADAS, ABIERTAS, PRIORIDADES, CAMPOS_REGISTRO, AREAS, AREAS_ORDEN, avatarHTML, emptyState, errorState,
  refreshIcons, todayISO, navigate, bindCounters, prefs, dayStartTs, dayEndTs, ayuda, avisar, fechaEjecTxt, fechaFinDe, ADJ_ACCEPT, ADJ_MAX_MB,
} from '../core.js';
import { box, txt, cardHead, btn, iconBtn, aviso, vacio, accion, subirArchivos, eviChips } from './exp_comun.js';
import { montarParametrosPrueba } from './exp_registro.js';
import { etapaProceso } from './exp_ejec.js';
import { etapaResultados, etapaRecomendaciones } from './exp_eval.js';
import { etapaDictamen, etapaCierre } from './exp_dict.js';

let root, table, P = null, E = null, tabActual = null, ejecSel = null;

export default {
  async render(el, params) {
    root = el;
    if (params.id) return renderDetalle(params.id, params.tab);
    return renderLista(params);
  },
  destroy() { root = null; table = null; P = null; },
};

// Etapa en la que se encuentra la prueba ('fin' = concluida)
export const etapaDe = (estado, e = {}) => ({ registrada: 'registro', en_preparacion: 'registro', preparada: 'registro', en_ejecucion: 'proceso',
  en_evaluacion: 'resultados', pendiente_resultados: 'resultados',
  pendiente_dictamen: 'dictamen', requiere_repeticion: 'dictamen', aprobada: 'dictamen', rechazada: 'dictamen',
  cerrada_aprobada: 'fin', cerrada_rechazada: 'fin', cancelada: 'registro' }[estado] || 'registro');
const objetoTxt = (p) => [p.receta_nombre || p.producto_nombre, p.materia_prima_nombre,
  p.proveedor_nombre, p.equipo_nombre, p.empaque, p.proceso].filter(Boolean).join(' · ');

// ============================== LISTA ==============================
async function renderLista(params) {
  let tipos = [], usuarios = [];
  try { [tipos, usuarios] = await Promise.all([getCat('tipos'), getCat('usuarios')]); } catch (err) { root.innerHTML = errorState(err); refreshIcons(); return; }
  root.innerHTML = `
    <section class="page-intro">
      <div><span class="eyebrow">Seguimiento</span><h1>Pruebas industriales</h1>
        <p>Registro → En proceso → Evaluación → Dictamen e informe.</p></div>
      <div class="page-actions">${btn('data-pl="csv"', 'download', 'Exportar CSV')}<button class="btn primary" data-pl="nueva">${icon('flask-conical')} Nueva prueba industrial</button></div>
    </section>
    <div class="card">
      <div class="toolbar">
        <div class="search">${icon('search')}<input type="search" id="pl-q" placeholder="Folio, cambio, receta, materia prima o equipo" aria-label="Buscar"></div>
        <select id="pl-tipo" aria-label="Tipo"><option value="">Todos los tipos</option>${tipos.map((t) => `<option value="${esc(t.codigo)}">${esc(t.nombre)}</option>`).join('')}</select>
        <select id="pl-estado" aria-label="Estado"><option value="abiertas">Abiertas</option><option value="cerradas">Cerradas</option><option value="">Todos los estados</option>
          ${Object.entries(ESTADOS_PRUEBA).filter(([k]) => !['en_preparacion', 'preparada'].includes(k)).map(([k, v]) => `<option value="${k}">${esc(v.label)}</option>`).join('')}</select>
        <select id="pl-resp" aria-label="Responsable"><option value="">Cualquier responsable</option><option value="yo">Yo</option>${usuarios.map((u) => `<option value="${esc(u.id)}">${esc(u.nombre)}</option>`).join('')}</select>
        <select id="pl-prio" aria-label="Prioridad"><option value="">Cualquier prioridad</option>${Object.entries(PRIORIDADES).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('')}</select>
        <span class="date-range"><input type="date" id="pl-desde" aria-label="Registrada desde"> a <input type="date" id="pl-hasta" aria-label="Registrada hasta"></span>
      </div>
      <div id="pl-table"></div>
    </div>`;
  const $ = (s) => root.querySelector(s);
  $('#pl-tipo').value = params.tipo || '';
  $('#pl-estado').value = params.estado ?? (prefs.get('prubind.pruebas.estado2') ?? 'abiertas');
  $('#pl-resp').value = params.resp || '';
  const consulta = (f, cols, count = true) => {
    let q = sb.from('v_pruebas_prubind').select(cols, count ? { count: 'exact' } : undefined);
    const s = sanitizeSearch(f.q);
    if (s) q = q.or(`folio.ilike.*${s}*,cambio.ilike.*${s}*,receta_nombre.ilike.*${s}*,materia_prima_nombre.ilike.*${s}*,equipo_nombre.ilike.*${s}*,empaque.ilike.*${s}*`);
    if (f.tipo) q = q.eq('tipo', f.tipo);
    if (f.estado === 'abiertas') q = q.in('estado', ABIERTAS);
    else if (f.estado === 'cerradas') q = q.in('estado', ['cerrada_aprobada', 'cerrada_rechazada']);
    else if (f.estado) q = q.eq('estado', f.estado);
    const r = f.resp === 'yo' ? state.profile.id : f.resp;
    if (r) q = q.or(`registrado_por.eq.${r},responsable_inicial_id.eq.${r},responsable_ejecucion_id.eq.${r}`);
    if (f.prio) q = q.eq('prioridad', f.prio);
    if (f.desde) q = q.gte('created_at', dayStartTs(f.desde));
    if (f.hasta) q = q.lt('created_at', dayEndTs(f.hasta));
    return q;
  };
  table = new DataTable($('#pl-table'), {
    sort: { key: 'created_at', asc: false },
    baseFilters: ['estado'],
    rowClass: (p) => `row-link ${p.prioridad === 'urgente' && !CERRADAS.includes(p.estado) ? 'row-urg' : ''}`,
    columns: [
      { label: 'Folio', sort: 'folio', render: (p) => `<b class="mono">${esc(p.folio)}</b><div class="cell-sub">${esc(p.tipo_nombre)}</div>` },
      { label: 'Prueba', sort: 'cambio', render: (p) => `<div class="cell-main">${esc(p.cambio)}</div>${objetoTxt(p) ? `<div class="cell-sub">${esc(objetoTxt(p))}</div>` : ''}` },
      { label: 'Prioridad', sort: 'prioridad', render: (p) => prioPill(p.prioridad) },
      { label: 'Responsable', render: (p) => { const rid = p.responsable_inicial_id || p.registrado_por; const u = usuarios.find((x) => x.id === rid);
        const nom = p.responsable_inicial_nombre || u?.nombre || p.registrado_por_nombre;
        return `<div class="user-cell">${avatarHTML(nom, u?.foto_url || (rid === p.registrado_por ? p.registrado_por_foto : null), 'sm')}<div class="user-txt"><div class="cell-main">${esc(nom)}</div></div></div>`; } },
      { label: 'Etapa', render: (p) => etapasMini(p) },
      { label: 'Estado', sort: 'estado', render: (p) => `${estadoPill(p.estado)}${p.ejecucion_actual > 1 ? `<div class="cell-sub">Ejecución #${p.ejecucion_actual}</div>` : ''}` },
      { label: 'Registrada', sort: 'created_at', render: (p) => `<span class="mono">${fmtDate(p.created_at.slice(0, 10))}</span>` },
    ],
    empty: { ico: 'flask-conical', title: 'Sin pruebas', text: 'Registre una prueba previamente acordada con “Nueva prueba industrial”.' },
    fetch: async ({ from, to, sort, filters: f }) => {
      const { data, count } = must(await paged(consulta(f, 'id, folio, tipo, tipo_nombre, cambio, producto_nombre, receta_nombre, receta_version, materia_prima_nombre, proveedor_nombre, equipo_nombre, empaque, proceso, prioridad, registrado_por, registrado_por_nombre, registrado_por_foto, responsable_inicial_id, responsable_inicial_nombre, estado, ejecucion_actual, created_at'), { from, to, sort }, [['created_at', false]]));
      return { rows: data, count };
    },
  });
  const filtros = () => ({ q: $('#pl-q').value, tipo: $('#pl-tipo').value, estado: $('#pl-estado').value, resp: $('#pl-resp').value, prio: $('#pl-prio').value, desde: $('#pl-desde').value, hasta: $('#pl-hasta').value });
  const apply = () => { prefs.set('prubind.pruebas.estado2', $('#pl-estado').value); return table.setFilters(filtros()); };
  $('#pl-q').addEventListener('input', debounce(apply, 350));
  ['#pl-tipo', '#pl-estado', '#pl-resp', '#pl-prio', '#pl-desde', '#pl-hasta'].forEach((s) => $(s).addEventListener('change', apply));
  root.addEventListener('click', async (e) => {
    if (e.target.closest('[data-pl="nueva"]')) { const id = await openRegistro(); if (id) navigate(`#/pruebas?id=${id}`); return; }
    if (e.target.closest('[data-pl="csv"]')) {
      try {
        const { data } = must(await consulta(filtros(), 'folio, tipo_nombre, cambio, receta_nombre, materia_prima_nombre, proveedor_nombre, equipo_nombre, prioridad, area_nombre, registrado_por_nombre, responsable_ejecucion_nombre, estado, ejecucion_actual, created_at, cerrada_at', false).order('created_at', { ascending: false }).limit(5000));
        exportarCSV(data);
      } catch (err) { toast(errMsg(err), 'error'); }
      return;
    }
    const tr = e.target.closest('tr.row-link');
    if (tr && !e.target.closest('a,button')) navigate(`#/pruebas?id=${tr.dataset.id}`);
  });
  await apply();
}

export function etapasMini(p) {
  const et = etapasDe(p.tipo);
  const cur = etapaDe(p.estado, { eval_faltantes: 1 });
  const n = cur === 'fin' ? et.length : et.findIndex(([k]) => k === cur);
  return `<div class="etapas-mini" title="${esc(ESTADOS_PRUEBA[p.estado]?.label)}">${et.map((_, i) => `<span class="${i < n ? 'done' : i === n ? 'cur' : ''} ${p.estado === 'cancelada' ? 'off' : ''}"></span>`).join('')}</div>`;
}

function exportarCSV(rows) {
  const cols = [['folio', 'Folio'], ['tipo_nombre', 'Tipo'], ['cambio', 'Cambio'], ['receta_nombre', 'Receta'], ['materia_prima_nombre', 'Materia prima'], ['proveedor_nombre', 'Proveedor'],
    ['equipo_nombre', 'Equipo'], ['prioridad', 'Prioridad'], ['area_nombre', 'Área'], ['registrado_por_nombre', 'Registró'], ['responsable_ejecucion_nombre', 'Responsable de ejecución'],
    ['estado', 'Estado'], ['ejecucion_actual', 'Ejecución'], ['created_at', 'Registrada'], ['cerrada_at', 'Cerrada']];
  const cel = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const out = '﻿' + [cols.map(([, l]) => cel(l)).join(','), ...rows.map((r) => cols.map(([k]) => cel(k === 'estado' ? ESTADOS_PRUEBA[r[k]]?.label : k.endsWith('_at') ? fmtDateTime(r[k]) : r[k])).join(','))].join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([out], { type: 'text/csv;charset=utf-8' }));
  a.download = `pruebas-industriales-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast(`${rows.length} prueba(s) exportadas.`, 'success');
}

// ============================== ETAPA 1 · REGISTRO ==============================
// v6.1: lo mismo que Compras manda por correo (material, proveedor, receta, cantidad, fecha de
// recepción, qué se busca, ficha técnica y responsable). Folio, fecha y quién registra se asignan
// solos; la fecha de la prueba la pone después el responsable.
// Devuelve el id creado, true al editar o false si se cancela
// Catálogos que se pueden ampliar desde el propio menú
const ALTA = {
  receta_version_id: { tipo: 'receta', cat: 'versiones', opcion: 'Agregar receta nueva…', campo: 'Nombre de la receta', listo: 'Receta agregada.' },
  materia_prima_id: { tipo: 'materia_prima', cat: 'materias', opcion: 'Agregar materia prima nueva…', campo: 'Nombre de la materia prima', listo: 'Materia prima agregada.' },
  proveedor_id: { tipo: 'proveedor', cat: 'proveedores', opcion: 'Agregar proveedor nuevo…', campo: 'Nombre del proveedor', listo: 'Proveedor agregado.' },
};
const NUEVO = '__nuevo__';
// Encabezado de cada bloque del formulario
// Un día de recepción del material (los adicionales se pueden quitar)
const diaRecepcion = (d, quitar) => `<div class="rec-dia"><input type="date" aria-label="Día de recepción" value="${esc(d || '')}">${quitar
  ? `<button type="button" class="icon-btn bad" data-rec="quitar" title="Quitar este día" aria-label="Quitar este día">${icon('x')}</button>` : ''}</div>`;
// Días de recepción como texto: «12/08/2026 y 17/08/2026»
export const diasRecepcionTxt = (p) => {
  const xs = (p?.fechas_recepcion?.length ? p.fechas_recepcion : [p?.fecha_recepcion]).filter(Boolean).map(fmtDate);
  return xs.length > 1 ? `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}` : xs[0] || '';
};
// Todo nombre de prueba empieza así
const PREFIJO_NOMBRE = 'Prueba industrial';
const paso = (n, titulo, sub, extra = '') => `<div class="fs-step full"><span class="fs-num">${n}</span><div><b>${esc(titulo)}</b><small>${esc(sub)}</small></div>${extra}</div>`;

export async function openRegistro(p = null) {
  let c;
  try {
    const [tipos, versiones, materias, proveedores, usuarios, unidades] = await Promise.all(['tipos', 'versiones', 'materias', 'proveedores', 'usuarios', 'unidades'].map((n) => getCat(n)));
    c = { tipos, versiones, materias, proveedores, usuarios, unidades };
  } catch (err) { toast(errMsg(err), 'error'); return false; }
  const tiposAct = c.tipos.filter((t) => t.activo || t.codigo === p?.tipo);
  const recetasDe = (vs) => vs.filter((v) => v.estado === 'vigente' || v.id === p?.receta_version_id).sort((a, b) => (a.receta?.nombre || '').localeCompare(b.receta?.nombre || ''));
  const optsDe = {
    receta_version_id: (sel) => opciones(recetasDe(c.versiones), sel, { label: (v) => v.receta?.nombre || '—', vacio: 'Selecciona…' }),
    materia_prima_id: (sel) => opciones(c.materias.filter((m) => m.activo !== false || m.id === sel), sel),
    proveedor_id: (sel) => opciones(c.proveedores.filter((m) => m.activo !== false || m.id === sel), sel, { vacio: 'Selecciona…' }),
  };
  const conNuevo = (campo, sel) => `${optsDe[campo](sel)}<option value="${NUEVO}">${ALTA[campo].opcion}</option>`;
  const kg = c.unidades.find((u) => u.simbolo === 'kg')?.id;
  const puedeFecha = !!p && puedeEn(p, 'responsable');
  // Materias primas de la prueba (una o varias, cada una con su cantidad)
  let materiales = [];
  if (p) {
    const { data } = await sb.from('prueba_materiales_prubind').select('materia_prima_id, cantidad, unidad_id').eq('prueba_id', p.id).order('created_at');
    materiales = data?.length ? data : p.materia_prima_id ? [{ materia_prima_id: p.materia_prima_id, cantidad: p.cantidad_evaluar, unidad_id: p.cantidad_unidad_id }] : [];
  }
  const unidadesAct = c.unidades.filter((u) => u.activo !== false);
  const filaMat = (x = {}, quitar = false) => `<div class="mat-fila">
      <select class="mat-mp" aria-label="Materia prima">${conNuevo('materia_prima_id', x.materia_prima_id || null)}</select>
      <input class="mat-cant" type="number" min="0" step="any" inputmode="decimal" value="${esc(x.cantidad ?? '')}" placeholder="Cantidad" aria-label="Cantidad aproximada">
      <select class="mat-un" data-native aria-label="Unidad">${opciones(unidadesAct, x.unidad_id || kg, { label: (u) => u.simbolo, vacio: null })}</select>
      ${quitar ? `<button type="button" class="icon-btn bad" data-mat="quitar" title="Quitar esta materia prima" aria-label="Quitar esta materia prima">${icon('x')}</button>` : '<span class="mat-hueco"></span>'}</div>`;
  // El nombre de la prueba se arma solo (materia prima · proveedor, o la receta, el empaque o el proceso); se puede cambiar
  let nombreTocado = !!p;
  // Cambio de materia prima o proveedor: qué se cambia (define el nombre; al editar se deduce del nombre)
  const queCambia = /cambio de proveedor/i.test(p?.cambio || '') ? 'proveedor' : 'materia_prima';
  return openModal({
    title: p ? `Editar registro ${p.folio}` : 'Nueva prueba industrial', size: 'lg', submitText: p ? 'Guardar cambios' : 'Registrar prueba',
    subtitle: p ? p.tipo_nombre : 'El folio, la fecha y la hora de registro se asignan al guardar. La fecha de la prueba la pone el responsable.',
    body: `<div class="form-grid">
        ${paso(1, 'Qué se va a probar', 'Tipo, proveedor y receta')}
        <div class="field full"><label for="rg-tipo">Tipo de prueba <span class="req">*</span></label>
          <select id="rg-tipo" name="tipo" required ${p ? 'disabled' : ''}>${opciones(tiposAct, p?.tipo, { value: (t) => t.codigo })}</select><small class="hint" id="rg-desc"></small></div>
        <div class="field full hidden" id="rg-que-w"><span class="label">¿Qué se cambia? <span class="req">*</span></span>
          <div class="rp-modo" role="radiogroup" aria-label="Qué se cambia">
            <label><input type="radio" name="que_cambia" value="materia_prima" ${queCambia === 'materia_prima' ? 'checked' : ''}><span>La materia prima</span></label>
            <label><input type="radio" name="que_cambia" value="proveedor" ${queCambia === 'proveedor' ? 'checked' : ''}><span>El proveedor</span></label></div></div>
        <div class="field" data-campo="proveedor"><label for="rg-prov" id="rg-prov-l">Proveedor</label><select id="rg-prov" name="proveedor_id">${conNuevo('proveedor_id', p?.proveedor_id)}</select></div>
        <div class="field" data-campo="receta"><label for="rg-rec">Receta en la que se probará ${ayuda('La receta oficial nunca se modifica con la prueba.')}</label>
          <select id="rg-rec" name="receta_version_id">${conNuevo('receta_version_id', p?.receta_version_id)}</select></div>
        <div class="field" data-campo="empaque"><label for="rg-emp">Material de empaque</label><input id="rg-emp" name="empaque" maxlength="200" value="${esc(p?.empaque || '')}" placeholder="Ej. Film formato 4x2"></div>
        <div class="field" data-campo="proceso"><label for="rg-proc">Proceso que cambia</label><input id="rg-proc" name="proceso" maxlength="200" value="${esc(p?.proceso || '')}"></div>
        <div class="field full"><label for="rg-cam">Nombre de la prueba <span class="req">*</span> ${ayuda("Siempre empieza con «Prueba industrial», el tipo y lo que se prueba; se llena solo y puede ajustarlo.")}</label>
          <input id="rg-cam" name="cambio" required minlength="3" maxlength="500" value="${esc(p?.cambio || '')}"></div>

        ${paso(2, 'Material para la prueba', 'Qué materia prima, cuánto llega y cuándo')}
        <div class="field full" data-campo="materia_prima"><span class="label">Materias primas y cantidad aproximada <span class="req" id="rg-mp-req">*</span></span>
          <div class="mat-filas" id="rg-mats">${(materiales.length ? materiales : [{}]).map((x, i) => filaMat(x, i > 0)).join('')}</div>
          <button type="button" class="link-btn" data-mat="mas">${icon('plus')} Agregar otra materia prima</button></div>
        <div class="field" data-sin="materia_prima"><label for="rg-cant">Cantidad aproximada</label>
          <div class="qty-in"><input id="rg-cant" name="cantidad_evaluar" type="number" min="0" step="any" inputmode="decimal" value="${esc(p?.cantidad_evaluar ?? '')}" placeholder="Ej. 100">
          <select name="cantidad_unidad_id" data-native aria-label="Unidad">${opciones(c.unidades.filter((u) => u.activo !== false), p?.cantidad_unidad_id || kg, { label: (u) => u.simbolo, vacio: null })}</select></div></div>
        <div class="field"><span class="label">Día de recepción ${ayuda('Si el material llega en partes, agregue cada día (p. ej. lunes 12 y jueves 17). Déjelo vacío si aún no se sabe.')}</span>
          <div class="rec-dias" id="rg-rec-dias">${(p?.fechas_recepcion?.length ? p.fechas_recepcion : [p?.fecha_recepcion || '']).map((d, i) => diaRecepcion(d, i > 0)).join('')}</div>
          <button type="button" class="link-btn" data-rec="mas">${icon('plus')} Agregar otro día</button></div>
        ${puedeFecha ? `<div class="field full"><span class="label">Fecha de la prueba ${ayuda('La pone el responsable. Un día o de una fecha a otra; si no se termina antes, se termina sola al acabar el último día.')}</span>
          <div class="date-range-in"><input name="fecha_planeada" type="date" aria-label="Desde" value="${esc(p?.fecha_planeada || '')}">
            <span>al</span><input name="fecha_fin" type="date" aria-label="Hasta (opcional)" value="${esc(p?.fecha_fin || '')}"></div></div>` : ''}

        ${paso(3, 'Objetivo y responsable', 'Qué se busca y quién la lleva')}
        <div class="field full"><label for="rg-objd">¿Qué se busca evaluar? <span class="req">*</span></label>
          <textarea id="rg-objd" name="objetivo_desc" required minlength="3" maxlength="500" rows="2" data-counter placeholder="Ej. La calidad del producto en la receta de Res">${esc(p?.objetivo_desc || '')}</textarea></div>
        <div class="field full"><label for="rg-resp">Responsable de la prueba <span class="req">*</span> ${ayuda('Pone la fecha de la prueba, la inicia y la termina. Se le avisa al registrar.')}</label>
          <select id="rg-resp" name="responsable_inicial_id" required>${opciones(c.usuarios.filter((u) => u.activo !== false || u.id === p?.responsable_inicial_id).sort((a, b) => a.nombre.localeCompare(b.nombre)),
            p?.responsable_inicial_id || null, { vacio: 'Selecciona…' })}</select></div>
        ${p ? '' : `<div class="field full"><label for="rg-ficha">Ficha técnica (opcional)</label><input id="rg-ficha" name="ficha" type="file" multiple accept="${ADJ_ACCEPT}">
          <small class="hint">PDF, foto o documento del proveedor. Hasta ${ADJ_MAX_MB} MB por archivo.</small></div>`}
      </div>`,
    onOpen: ({ form }) => {
      bindCounters(form);
      const tipoSel = () => p?.tipo || form.elements.tipo.value;
      const nombreAuto = () => {
        if (nombreTocado) return;
        const t = c.tipos.find((x) => x.codigo === tipoSel()); const campos = t?.campos_registro || [];
        const sel = (n, xs, lbl = (x) => x.nombre) => { const v = form.elements[n]?.value; const x = v && v !== NUEVO ? xs.find((y) => y.id === v) : null; return x ? lbl(x) : ''; };
        const receta = campos.includes('receta') ? sel('receta_version_id', c.versiones, (v) => v.receta?.nombre || '') : '';
        // Solo la materia prima que cambia (la primera de la lista), no todas
        const mpSel = campos.includes('materia_prima') ? form.querySelector('.mat-mp')?.value : '';
        const mp = c.materias.find((m) => m.id === mpSel)?.nombre || '';
        const prov = campos.includes('proveedor') ? sel('proveedor_id', c.proveedores) : '';
        const emp = campos.includes('empaque') ? form.elements.empaque.value.trim() : '';
        const proc = campos.includes('proceso') ? form.elements.proceso.value.trim() : '';
        const que = form.querySelector('input[name=que_cambia]:checked')?.value || 'materia_prima';
        // «Prueba industrial - tipo - lo que se prueba», p. ej. «Prueba industrial - Cambio de proveedor - Pecuarios del Norte»
        const [tipo, objeto] = {
          producto_nuevo: ['Nuevo producto', ''],
          cambio_formulacion: ['Cambio de formulación', receta],
          cambio_proveedor: que === 'proveedor' ? ['Cambio de proveedor', prov] : ['Cambio de materia prima', mp],
          material_empaque: ['Material de empaque', emp],
          cambio_proceso: ['Cambio de proceso', proc],
        }[t?.codigo] || [t?.nombre || '', ''];
        form.elements.cambio.value = [PREFIJO_NOMBRE, tipo, objeto].filter(Boolean).join(' - ');
      };
      // Días de recepción: uno o varios días sueltos
      form.addEventListener('click', (e) => {
        if (e.target.closest('[data-rec="mas"]')) { form.querySelector('#rg-rec-dias').insertAdjacentHTML('beforeend', diaRecepcion('', true)); refreshIcons(); form.querySelector('#rg-rec-dias .rec-dia:last-child input')?.focus(); }
        const q = e.target.closest('[data-rec="quitar"]');
        if (q) q.closest('.rec-dia').remove();
        // Materias primas: agregar o quitar renglones
        if (e.target.closest('[data-mat="mas"]')) { form.querySelector('#rg-mats').insertAdjacentHTML('beforeend', filaMat({}, true)); refreshIcons(); form.querySelector('#rg-mats .mat-fila:last-child .mat-mp')?.focus(); }
        const qm = e.target.closest('[data-mat="quitar"]');
        if (qm) { qm.closest('.mat-fila').remove(); nombreAuto(); }
      });
      // "Agregar materia prima nueva…" en cualquiera de los renglones
      form.addEventListener('focusin', (e) => { if (e.target.matches('.mat-mp') && e.target.value !== NUEVO) e.target.dataset.previo = e.target.value; });
      form.addEventListener('change', async (e) => {
        const s = e.target.closest('.mat-mp');
        if (!s) return;
        if (s.value !== NUEVO) { s.dataset.previo = s.value; nombreAuto(); return; }
        const A = ALTA.materia_prima_id;
        const r = await confirmDialog({ title: A.opcion.replace('…', ''), message: 'Queda guardado en el catálogo para usarlo en otras pruebas.', confirmText: 'Agregar', input: { label: A.campo, required: true, maxlength: 150 } });
        if (!r) { s.value = s.dataset.previo || ''; return; }
        try {
          const { data: id } = must(await sb.rpc('prubind_alta_rapida', { p_tipo: A.tipo, p_nombre: r.value }));
          invalidateCat(A.cat); c[A.cat] = await getCat(A.cat, { force: true });
          form.querySelectorAll('.mat-mp').forEach((x) => { const v = x === s ? id : x.value; x.innerHTML = conNuevo('materia_prima_id', v); x.value = v; });
          s.dataset.previo = id; nombreAuto(); toast(A.listo, 'success');
        } catch (err) { toast(errMsg(err), 'error'); s.value = s.dataset.previo || ''; }
      });
      form.elements.cambio.addEventListener('input', () => { nombreTocado = form.elements.cambio.value.trim() !== ''; });
      const sync = () => {
        const t = c.tipos.find((x) => x.codigo === tipoSel());
        const campos = t?.campos_registro || [];
        form.querySelector('#rg-desc').textContent = t?.descripcion || '';
        form.querySelectorAll('[data-campo]').forEach((w) => w.classList.toggle('hidden', !campos.includes(w.dataset.campo)));
        form.querySelectorAll('[data-sin]').forEach((w) => w.classList.toggle('hidden', campos.includes(w.dataset.sin)));
        // La materia prima es obligatoria cuando la prueba es de materia prima o proveedor; en los demás tipos, opcional
        form.querySelector('#rg-mp-req').classList.toggle('hidden', t?.codigo !== 'cambio_proveedor');
        form.elements.receta_version_id.required = t?.codigo === 'cambio_formulacion';
        form.elements.cambio.placeholder = t?.codigo === 'producto_nuevo' ? 'Prueba industrial - Nuevo producto - nombre de la receta' : 'Se llena solo';
        const esMp = t?.codigo === 'cambio_proveedor';
        form.querySelector('#rg-que-w').classList.toggle('hidden', !esMp);
        const nuevoProv = esMp && form.querySelector('input[name=que_cambia]:checked')?.value === 'proveedor';
        form.querySelector('#rg-prov-l').innerHTML = nuevoProv ? 'Proveedor nuevo <span class="req">*</span>' : 'Proveedor';
        form.elements.proveedor_id.required = nuevoProv;
        nombreAuto();
      };
      form.elements.tipo.addEventListener('change', sync); sync();
      form.querySelectorAll('input[name=que_cambia]').forEach((r) => r.addEventListener('change', sync));
      ['proveedor_id', 'receta_version_id', 'empaque', 'proceso'].forEach((n) => form.elements[n]?.addEventListener(n === 'empaque' || n === 'proceso' ? 'input' : 'change', nombreAuto));
      // "Agregar … nuevo" desde el menú (la materia prima se maneja por renglón, arriba)
      Object.keys(ALTA).filter((campo) => campo !== 'materia_prima_id').forEach((campo) => {
        const sel = form.elements[campo]; let previo = sel.value;
        sel.addEventListener('focus', () => { if (sel.value !== NUEVO) previo = sel.value; });
        sel.addEventListener('change', async () => {
          if (sel.value !== NUEVO) { previo = sel.value; return; }
          const A = ALTA[campo];
          const r = await confirmDialog({ title: A.opcion.replace('…', ''), message: A.tipo === 'receta'
            ? 'Se crea la receta y queda disponible para todas las pruebas. Sus ingredientes se capturan en Recetas.'
            : 'Queda guardado en el catálogo para usarlo en otras pruebas.', confirmText: 'Agregar', input: { label: A.campo, required: true, maxlength: 150 } });
          if (!r) { sel.value = previo; return; }
          try {
            const { data: id } = must(await sb.rpc('prubind_alta_rapida', { p_tipo: A.tipo, p_nombre: r.value }));
            invalidateCat(A.cat); if (campo === 'receta_version_id') invalidateCat('productos');
            c[A.cat] = await getCat(A.cat, { force: true });
            sel.innerHTML = conNuevo(campo, id); sel.value = id; previo = id;
            nombreAuto();
            toast(A.listo, 'success');
          } catch (err) { toast(errMsg(err), 'error'); sel.value = previo; }
        });
      });
    },
    onSubmit: async ({ form }) => {
      const f = form.elements;
      if (!checkForm(form, {
        fecha_fin: (v) => (v && (!f.fecha_planeada?.value || v < f.fecha_planeada.value) ? 'La fecha final no puede ser anterior a la inicial.' : ''),
      })) return false;
      const v = formValues(form);
      const t = c.tipos.find((x) => x.codigo === (p?.tipo || v.tipo));
      const campo = (k, val) => ((t?.campos_registro || []).includes(k) && val !== NUEVO ? nullIfEmpty(val) : null);
      // Materias primas: un renglón por cada una (sin repetir); la primera queda también en la prueba
      const conMp = (t?.campos_registro || []).includes('materia_prima');
      const mats = [];
      if (conMp) {
        for (const row of form.querySelectorAll('.mat-fila')) {
          const mp = row.querySelector('.mat-mp').value; const q = numOrNull(row.querySelector('.mat-cant').value);
          if (!mp || mp === NUEVO) { if (q != null) { row.querySelector('.mat-mp').focus(); throw new Error('Elija la materia prima de cada cantidad.'); } continue; }
          if (mats.some((x) => x.materia_prima_id === mp)) { row.querySelector('.mat-mp').focus(); throw new Error('Hay una materia prima repetida.'); }
          if (q != null && q <= 0) { row.querySelector('.mat-cant').focus(); throw new Error('La cantidad debe ser mayor que cero.'); }
          mats.push({ materia_prima_id: mp, cantidad: q, unidad_id: q == null ? null : row.querySelector('.mat-un').value || null });
        }
        if (t?.codigo === 'cambio_proveedor' && !mats.length) { form.querySelector('.mat-mp')?.focus(); throw new Error('Elija al menos una materia prima.'); }
      }
      const cant = conMp ? (mats[0]?.cantidad ?? null) : numOrNull(v.cantidad_evaluar);
      const dias = [...new Set([...form.querySelectorAll('.rec-dia input')].map((i) => i.value).filter(Boolean))].sort();
      const payload = {
        cambio: /^prueba industrial/i.test(v.cambio.trim()) ? v.cambio.trim() : `${PREFIJO_NOMBRE} - ${v.cambio.trim()}`, objetivo_desc: v.objetivo_desc.trim(),
        receta_version_id: campo('receta', v.receta_version_id), materia_prima_id: mats[0]?.materia_prima_id || null,
        proveedor_id: campo('proveedor', v.proveedor_id), empaque: campo('empaque', v.empaque), proceso: campo('proceso', v.proceso),
        cantidad_evaluar: cant, cantidad_unidad_id: cant == null ? null : conMp ? mats[0].unidad_id : nullIfEmpty(v.cantidad_unidad_id),
        fechas_recepcion: dias.length ? dias : null, fecha_recepcion: dias[0] || null, fecha_recepcion_fin: null,
        responsable_inicial_id: nullIfEmpty(v.responsable_inicial_id),
        ...(puedeFecha ? { fecha_planeada: nullIfEmpty(v.fecha_planeada), fecha_fin: nullIfEmpty(v.fecha_fin) } : {}),
      };
      const guardarMats = async (pid) => {
        must(await sb.from('prueba_materiales_prubind').delete().eq('prueba_id', pid));
        if (mats.length) must(await sb.from('prueba_materiales_prubind').insert(mats.map((x) => ({ ...x, prueba_id: pid }))));
      };
      if (p) {
        mustRow(await sb.from('pruebas_prubind').update(payload).eq('id', p.id).select('id'));
        if (conMp) await guardarMats(p.id);
        toast('Registro actualizado.', 'success'); return true;
      }
      const { data } = must(await sb.from('pruebas_prubind').insert({ ...payload, tipo: v.tipo, registrado_por: state.profile.id }).select('id, folio').single());
      avisar('nueva_prueba', data.id);
      const avisos = [];
      if (mats.length) { try { await guardarMats(data.id); } catch (err) { avisos.push(`las materias primas no se guardaron (${errMsg(err)})`); } }
      const fichas = [...(f.ficha?.files || [])];
      if (fichas.length) {
        try { await subirArchivos(data, fichas, { etapa: 'registro', descripcion: 'Ficha técnica' }); } catch (err) { avisos.push(`la ficha técnica no se subió (${errMsg(err)})`); }
      }
      toast(avisos.length ? `Prueba ${data.folio} registrada, pero ${avisos.join(' y ')}.` : `Prueba registrada con folio ${data.folio}.`, avisos.length ? 'warning' : 'success', avisos.length ? 8000 : 4200);
      return data.id;
    },
  });
}

// ============================== EXPEDIENTE ==============================
async function cargar(id) {
  const [p, e] = await Promise.all([
    sb.from('v_pruebas_prubind').select('*').eq('id', id).maybeSingle(),
    sb.rpc('prubind_eval_estado', { p_prueba: id }),
  ]);
  if (p.error) throw p.error;
  if (e.error) throw e.error;
  return [p.data, e.data];
}

async function renderDetalle(id, tab) {
  root.innerHTML = '<div class="card"><div class="skeleton" style="height:28px;width:40%"></div><div class="skeleton" style="height:16px;margin-top:12px"></div></div>';
  try { [P, E] = await cargar(id); } catch (err) { root.innerHTML = errorState(err); refreshIcons(); return; }
  if (!root) return;
  if (!P) {
    root.innerHTML = `<div class="card">${emptyState({ ico: 'search-x', title: 'Prueba no encontrada', text: 'Pudo haber sido eliminada o no tiene acceso.', action: `<a class="btn secondary" href="#/pruebas">${icon('arrow-left')} Volver a pruebas</a>` })}</div>`;
    refreshIcons(); return;
  }
  // Pestañas de versiones anteriores
  const ALIAS_TAB = { preparacion: 'registro', ejecucion: 'proceso', evaluacion: 'resultados', complementarias: 'proceso', evidencia: 'proceso', recomendaciones: 'resultados', cierre: 'dictamen' };
  const actual = etapaDe(P.estado, E);
  tabActual = ALIAS_TAB[tab] || tab || (actual === 'fin' ? 'dictamen' : actual);
  ejecSel = null;
  pintar();
  root.addEventListener('click', onClick);
  await cargarTab();
}

function pintar() {
  const et = etapasDe(P.tipo);
  const cur = etapaDe(P.estado, E);
  const n = cur === 'fin' ? et.length : et.findIndex(([k]) => k === cur);
  const tabs = [...et, ['seguimiento', 'Seguimiento', 'messages-square']];
  root.innerHTML = `
    <a class="back-link" href="#/pruebas">${icon('arrow-left')} Pruebas</a>
    <section class="prueba-head card">
      <div class="ph-top">
        <div class="ph-title">
          <span class="eyebrow">${esc(P.folio)} · ${esc(P.tipo_nombre)}${P.ejecucion_actual > 1 ? ` · ejecución #${P.ejecucion_actual}` : ''}</span>
          <h1>${esc(P.cambio)}</h1>
          <p>${objetoTxt(P) ? `${esc(objetoTxt(P))} · ` : ''}Registró ${esc(P.registrado_por_nombre)} el ${fmtDateTime(P.created_at)}</p>
        </div>
        <div class="ph-estado">${estadoPill(P.estado)} ${prioPill(P.prioridad)}</div>
      </div>
      <ol class="stepper ${P.estado === 'cancelada' ? 'is-cancelled' : ''}" aria-label="Etapas de la prueba">${et.map(([k, l], i) => {
        const done = i < n; const ultima = i === et.length - 1;
        const cls = done ? `done ${ultima && P.estado === 'cerrada_rechazada' ? 'rechazada' : ultima && P.estado === 'cerrada_aprobada' ? 'aprobada' : ''}` : i === n ? 'current' : '';
        return `<li class="${cls}"><button type="button" class="st-dot" data-tab="${k}" aria-label="${esc(l)}">${done ? icon('check') : i + 1}</button><span class="st-lbl">${esc(l)}</span></li>`;
      }).join('')}</ol>
      ${P.estado === 'cancelada' ? aviso(`<b>Prueba cancelada</b> por ${esc(P.cancelado_por_nombre || '—')} el ${fmtDateTime(P.cancelado_at)}: ${esc(P.motivo_cancelacion)}`, 'warn', 'ban') : ''}
      ${siguientePaso()}
      <div class="ph-actions">${accionesHTML()}</div>
    </section>
    <div class="tabs mt" role="tablist">${tabs.map(([k, l, ic]) => `<button role="tab" data-tab="${k}" class="${k === tabActual ? 'active' : ''}" aria-selected="${k === tabActual}">${icon(ic)} ${esc(l)}</button>`).join('')}</div>
    <div id="pd-pane"></div>`;
  refreshIcons();
}

// Qué falta y a quién le corresponde
function siguientePaso() {
  const e = P.estado;
  // Áreas cuyo responsable (usted) aún no define sus parámetros ni indicó que no tiene nada que evaluar
  const sinPar = E.sin_parametros || [];
  const porDefinir = AREAS_ORDEN.filter((a) => !(E.areas || []).includes(a) && !sinPar.includes(a) && autoridad(P.tipo, `evaluar_${a}`));
  const definir = porDefinir.length
    ? [`Definir los parámetros de ${porDefinir.map((a) => AREAS[a].label).join(' y ')} (pestaña Registro).`, true] : null;
  const resp = P.responsable_inicial_nombre || P.registrado_por_nombre || 'el responsable';
  const registro = puedeEn(P, 'responsable')
    ? ['Iniciar la prueba cuando esté lista (usted es el responsable).', true]
    : definir || [`Esperando a que ${resp} (responsable) la inicie.`, false];
  const misAreas = AREAS_ORDEN.filter((a) => autoridad(P.tipo, `evaluar_${a}`) || autoridad(P.tipo, `capturar_${a}`));
  const fin = fechaFinDe(P);
  const proceso = definir || (puedeEn(P, 'responsable') && fin && fin <= todayISO() ? ['Terminar la prueba (hoy concluye su fecha de ejecución).', true]
    : [misAreas.length ? 'Registrar los datos de su área (botón «Registrar datos»).' : 'Las áreas registran sus parámetros.', misAreas.length > 0 || puedeEn(P, 'responsable')]);
  const evalua = E.eval_faltantes > 0
    ? [`Evaluar los parámetros de cada área (${E.eval_faltantes} pendientes, pestaña Evaluación).`, puedeEn(P, 'evaluar')]
    : [`Veredicto de cada área (${E.recom_faltantes} pendientes).`, puedeEn(P, 'evaluar')];
  const msgs = {
    registrada: definir && !puedeEn(P, 'responsable') ? definir : registro, en_preparacion: registro, preparada: registro, en_ejecucion: proceso,
    en_evaluacion: evalua, pendiente_resultados: evalua,
    pendiente_dictamen: ['Alta Dirección emite el dictamen.', autoridad(P.tipo, 'dictaminar')],
    requiere_repeticion: ['Iniciar una nueva ejecución.', puedeEn(P, 'preparar') || autoridad(P.tipo, 'dictaminar')],
    aprobada: ['Cerrar la prueba.', autoridad(P.tipo, 'cerrar')],
    rechazada: ['Cerrar la prueba.', autoridad(P.tipo, 'cerrar')],
  }[e];
  if (!msgs) return '';
  return `<div class="next-step ${msgs[1] ? 'mine' : ''}">${icon(msgs[1] ? 'hand' : 'navigation')}<span><b>${msgs[1] ? 'Te corresponde:' : 'Siguiente paso:'}</b> ${esc(msgs[0])}</span></div>`;
}

function accionesHTML() {
  const e = P.estado, b = [];
  const B = (a, ico, t, cls = 'secondary') => b.push(`<button class="btn ${cls}" data-pa="${a}">${icon(ico)} ${esc(t)}</button>`);
  const antes = ['registrada', 'en_preparacion', 'preparada'].includes(e);
  if (antes && puedeEn(P, 'responsable')) B('iniciar', 'play', 'Iniciar prueba', 'green');
  if (antes && puedeEn(P, 'preparar')) B('editar', 'pencil', 'Editar registro');
  if (e === 'en_ejecucion' && puedeEn(P, 'responsable')) B('terminar', 'flag', 'Terminar prueba', 'navy');
  if (e === 'requiere_repeticion' && (puedeEn(P, 'preparar') || autoridad(P.tipo, 'dictaminar'))) B('nueva_ejecucion', 'repeat', 'Iniciar nueva ejecución', 'primary');
  b.push(`<button class="btn secondary" data-pa="imprimir">${icon('printer')} Informe</button>`);
  if (!CERRADAS.includes(e) && puedeEn(P, 'cancelar')) B('cancelar', 'ban', 'Cancelar prueba', 'cancel-btn');
  if (e === 'registrada' && (P.registrado_por === state.profile.id || state.isAdmin)) B('eliminar', 'trash-2', 'Eliminar', 'del-btn');
  return b.join('');
}

// v6.1: Recomendaciones va dentro de Evaluación y Cierre dentro de Dictamen
const TAB_UNIDA = { recomendaciones: 'resultados', cierre: 'dictamen' };
async function tabEvaluacion(pane, ctx) {
  pane.innerHTML = '<div id="ev-parametros"></div><div id="ev-veredicto"><div class="section-label">Veredicto de cada área</div></div>';
  await etapaResultados(pane.querySelector('#ev-parametros'), ctx);
  const v = document.createElement('div'); pane.querySelector('#ev-veredicto').appendChild(v);
  await etapaRecomendaciones(v, ctx);
}
async function tabDictamen(pane, ctx) {
  // Cerrada o cancelada: informe y dictamen; antes: dictamen y, debajo, el informe para imprimir el avance
  if ([...CERRADAS, 'aprobada', 'rechazada'].includes(ctx.P.estado)) { await etapaCierre(pane, ctx); return; }
  pane.innerHTML = '<div id="dc-dictamen"></div><div id="dc-informe" class="mt"></div>';
  await etapaDictamen(pane.querySelector('#dc-dictamen'), ctx);
  await etapaCierre(pane.querySelector('#dc-informe'), ctx);
}

async function refrescar(tab = tabActual, ejecucion = null) {
  if (!P || !root) return;
  document.dispatchEvent(new Event('prubind:cambio'));
  try {
    const [np, ne] = await cargar(P.id);
    if (!root) return;
    if (!np) { navigate('#/pruebas'); return; }
    P = np; E = ne; tabActual = TAB_UNIDA[tab] || tab; ejecSel = ejecucion;
    pintar();
    await cargarTab();
  } catch (err) { toast(errMsg(err), 'error'); }
}

async function cargarTab() {
  const viejo = root?.querySelector('#pd-pane');
  if (!viejo) return;
  // En pantallas angostas las pestañas se desplazan: centrar la activa sin mover la página
  const tb = root.querySelector('.tabs'), act = tb?.querySelector('.active');
  if (tb && act && tb.scrollWidth > tb.clientWidth) {
    const r = act.getBoundingClientRect(), rt = tb.getBoundingClientRect();
    tb.scrollLeft += r.left - rt.left - (rt.width - r.width) / 2;
  }
  // Contenedor nuevo: los listeners de la pestaña anterior no se acumulan
  const pane = viejo.cloneNode(false); viejo.replaceWith(pane);
  pane.innerHTML = '<div class="card"><div class="skeleton" style="height:120px"></div></div>';
  const tab = tabActual;
  const ctx = { P, E, ejecucion: ejecSel, refrescar };
  try {
    const f = { registro: tabRegistro, proceso: etapaProceso, resultados: tabEvaluacion, dictamen: tabDictamen, seguimiento: tabSeguimiento }[tab] || tabRegistro;
    await f(pane, ctx);
    bindCounters(pane);
  } catch (err) {
    console.error(err);
    if (root && tab === tabActual) pane.innerHTML = `<div class="card">${errorState(err).replace('data-action="retry"', 'data-retry')}</div>`;
  }
  refreshIcons();
}

async function onClick(e) {
  const t = e.target.closest('[data-tab]');
  if (t) {
    tabActual = t.dataset.tab; ejecSel = null;
    root.querySelectorAll('.tabs [data-tab]').forEach((b) => { b.classList.toggle('active', b.dataset.tab === tabActual); b.setAttribute('aria-selected', String(b.dataset.tab === tabActual)); });
    history.replaceState(null, '', `#/pruebas?id=${P.id}&tab=${tabActual}`);
    cargarTab(); return;
  }
  if (e.target.closest('[data-retry]')) { cargarTab(); return; }
  const a = e.target.closest('[data-pa]');
  if (!a) return;
  try {
    switch (a.dataset.pa) {
      case 'editar': if (await openRegistro(P)) refrescar(); return;
      case 'iniciar': {
        const sinPar = E.sin_parametros || [];
        const lineas = AREAS_ORDEN.map((a) => `<li>${icon(AREAS[a].ico)} <b>${esc(AREAS[a].label)}:</b> ${(E.areas || []).includes(a) ? 'parámetros definidos'
          : sinPar.includes(a) ? 'sin nada que evaluar' : 'sin parámetros aún'}</li>`).join('');
        // El responsable pone la fecha de la prueba: un día o de una fecha a otra (hoy, si no la había puesto)
        const ok = await openModal({
          title: `Iniciar ${P.folio}`, subtitle: P.cambio, size: 'sm', submitText: 'Iniciar prueba',
          body: `<div class="field"><span class="label">Fecha de la prueba <span class="req">*</span> ${ayuda('Un día o de una fecha a otra. Si no se termina antes, se termina sola al acabar el último día.')}</span>
              <div class="date-range-in"><input name="desde" type="date" required aria-label="Desde" value="${esc(P.fecha_planeada || todayISO())}">
                <span>al</span><input name="hasta" type="date" aria-label="Hasta (opcional)" value="${esc(P.fecha_fin || '')}"></div>
              <small class="hint">Deje la segunda vacía si es un solo día.</small></div>
            <p class="hint">Se avisará a las áreas para que registren.</p><ul class="ini-areas">${lineas}</ul>`,
          onSubmit: async ({ form }) => {
            const { desde, hasta } = form.elements;
            if (!checkForm(form, { hasta: (v) => (v && v < desde.value ? 'La fecha final no puede ser anterior a la inicial.' : '') })) return false;
            const fin = hasta.value && hasta.value !== desde.value ? hasta.value : null;
            if (desde.value !== P.fecha_planeada || fin !== (P.fecha_fin || null)) {
              mustRow(await sb.from('pruebas_prubind').update({ fecha_planeada: desde.value, fecha_fin: fin }).eq('id', P.id).select('id'));
            }
            await accion(P.id, 'iniciar');
          },
        });
        if (!ok) return;
        toast('Prueba iniciada.', 'success'); refrescar('proceso'); return;
      }
      case 'terminar': {
        if (!await confirmDialog({ title: `Terminar ${P.folio}`, message: 'Ya no se agregarán batches. Las áreas completan su evaluación.', confirmText: 'Terminar prueba' })) return;
        const est = await accion(P.id, 'terminar_ejecucion');
        toast(est === 'pendiente_dictamen' ? 'Prueba terminada; pasó a dictamen.' : 'Prueba terminada.', 'success');
        refrescar(est === 'pendiente_dictamen' ? 'dictamen' : 'resultados'); return;
      }
      case 'nueva_ejecucion':
        if (!await confirmDialog({ title: 'Nueva ejecución', message: `Se abrirá la ejecución #${P.ejecucion_actual + 1} vinculada a ${P.folio}, con los mismos parámetros a evaluar. El historial anterior se conserva.`, confirmText: 'Iniciar' })) return;
        await accion(P.id, 'nueva_ejecucion'); toast('Nueva ejecución abierta.', 'success'); refrescar('proceso'); return;
      case 'imprimir': tabActual = 'dictamen'; refrescar('dictamen'); return;
      case 'cancelar': {
        const r = await confirmDialog({ title: `Cancelar ${P.folio}`, message: 'La prueba quedará cancelada y no podrá modificarse. Su información se conserva.', confirmText: 'Cancelar prueba', danger: true,
          input: { label: 'Motivo de la cancelación', required: true, maxlength: 500 } });
        if (!r) return;
        await accion(P.id, 'cancelar', { texto: r.value }); toast('Prueba cancelada.', 'success'); refrescar(); return;
      }
      case 'eliminar':
        if (!await confirmDialog({ title: `Eliminar ${P.folio}`, message: 'Se eliminará el registro. Esta acción no se puede deshacer.', confirmText: 'Eliminar', danger: true })) return;
        mustRow(await sb.from('pruebas_prubind').delete().eq('id', P.id).select('id'));
        toast('Registro eliminado.', 'success'); navigate('#/pruebas'); return;
      default: return;
    }
  } catch (err) { toast(errMsg(err), 'error'); }
}

// ---------- Pestaña Registro ----------
async function tabRegistro(pane) {
  const editable = ['registrada', 'en_preparacion', 'preparada'].includes(P.estado) && puedeEn(P, 'preparar');
  // Puesto de quien registró (para la tarjeta de la persona)
  let puesto = '', resp = null, fichas = [], mats = [];
  try {
    const { data } = await sb.from('prueba_materiales_prubind').select('cantidad, mp:materias_primas_prubind(nombre), un:unidades_prubind(simbolo)').eq('prueba_id', P.id).order('created_at');
    mats = data || [];
  } catch { /* sin materiales */ }
  try {
    const { data } = await sb.from('adjuntos_prubind').select('id, nombre, ruta').eq('prueba_id', P.id).eq('etapa', 'registro').order('created_at');
    fichas = data || [];
  } catch { /* sin adjuntos */ }
  try {
    const [us, ps] = await Promise.all([getCat('usuarios'), getCat('puestos')]);
    const u = us.find((x) => x.id === P.registrado_por);
    puesto = ps.find((x) => x.id === u?.puesto_id)?.nombre || '';
    resp = us.find((x) => x.id === (P.responsable_inicial_id || P.registrado_por));
  } catch { /* sin puesto */ }
  const ICO = { producto: 'cooking-pot', receta: 'cooking-pot', materia_prima: 'wheat', proveedor: 'truck', empaque: 'package', proceso: 'cog', equipo: 'wrench' };
  const VAL = { producto: P.receta_nombre || P.producto_nombre, receta: P.receta_nombre, materia_prima: P.materia_prima_nombre,
    proveedor: P.proveedor_nombre, empaque: P.empaque, proceso: P.proceso, equipo: P.equipo_nombre };
  const dato = (ico, l, v) => `<div class="rg-dato"><span class="rd-ico">${icon(ico)}</span><div><small>${esc(l)}</small><b>${v}</b></div></div>`;
  const hoy = todayISO();
  const enCurso = P.fecha_planeada && P.fecha_planeada <= hoy && fechaFinDe(P) >= hoy;
  const fecha = P.fecha_planeada ? `${esc(fechaEjecTxt(P))}${enCurso ? ' <em class="rd-hoy">Hoy</em>' : ''}` : '<span class="cell-sub">Sin fecha</span>';
  pane.innerHTML = `<div class="card rg-ficha">
      <div class="rg-main">
        <div class="rg-top"><span class="pc-folio mono">${esc(P.folio)}</span><span class="rg-tipo">${esc(P.tipo_nombre)}</span>
          ${editable ? `<span class="rg-edit">${btn('data-pa="editar"', 'pencil', 'Editar', 'ghost sm')}</span>` : ''}</div>
        <h3 class="rg-nombre">${esc(P.cambio)}</h3>
        <p class="rg-obj">${icon('target')}<span><small>Qué se busca evaluar</small>${esc(P.objetivo_desc || P.objetivo_nombre || 'Sin objetivo')}</span></p>
        <div class="rg-datos">
          ${(P.campos_registro || []).filter((k) => VAL[k] && !(k === 'materia_prima' && mats.length)).map((k) => dato(ICO[k] || 'circle', k === 'receta' ? 'Receta en la que se prueba' : CAMPOS_REGISTRO[k], esc(VAL[k]))).join('')}
          ${mats.length ? dato('wheat', mats.length > 1 ? 'Materias primas y cantidad' : 'Materia prima y cantidad', mats.map((x) => `<span class="rd-mat">${esc(x.mp?.nombre || '—')}${x.cantidad != null ? ` · ${esc(fmtQty(x.cantidad, x.un?.simbolo || ''))}` : ''}</span>`).join(''))
            : P.cantidad_evaluar != null ? dato('scale', 'Cantidad aproximada', esc(fmtQty(P.cantidad_evaluar, P.cantidad_unidad || ''))) : ''}
          ${dato('truck', 'Recepción del material', diasRecepcionTxt(P) ? `<span class="rd-fecha">${esc(diasRecepcionTxt(P))}</span>` : '<span class="cell-sub">Sin fecha</span>')}
          ${dato('calendar', 'Fecha de la prueba', P.fecha_planeada ? `<span class="rd-fecha">${fecha}</span>` : '<span class="cell-sub">La pone el responsable al iniciar</span>')}
          ${dato('user-check', 'Responsable', `<span class="rd-resp">${avatarHTML(resp?.nombre || P.responsable_inicial_nombre || P.registrado_por_nombre, resp?.foto_url, 'xs')} ${esc(resp?.nombre || P.responsable_inicial_nombre || P.registrado_por_nombre)}</span>`)}
          ${P.prioridad !== 'normal' ? dato('flag', 'Prioridad', `${prioPill(P.prioridad)}${P.prioridad_just ? `<span class="rd-sub">${esc(P.prioridad_just)}</span>` : ''}`) : ''}
        </div>
        <div class="rg-ficha-tec"><small>Ficha técnica</small>${eviChips(fichas) || '<span class="cell-sub">Sin ficha técnica.</span>'}
          ${editable ? `<label class="btn ghost sm">${icon('paperclip')} Adjuntar ficha técnica<input type="file" id="rg-ficha-add" class="sr-only" multiple accept="${ADJ_ACCEPT}"></label>` : ''}</div>
      </div>
      <aside class="rg-persona">
        <small>Registró la prueba</small>
        ${avatarHTML(P.registrado_por_nombre, P.registrado_por_foto, 'lg')}
        <b>${esc(P.registrado_por_nombre)}</b>
        ${puesto ? `<span class="rp-puesto">${esc(puesto)}</span>` : ''}
        <span class="rp-fecha">${icon('clock')} ${fmtDateTime(P.created_at)}</span>
      </aside>
    </div>
    <div id="rg-par"></div>`;
  refreshIcons();
  const recargar = () => refrescar('registro');
  pane.querySelector('#rg-ficha-add')?.addEventListener('change', async (e) => {
    const files = [...e.target.files];
    if (!files.length) return;
    try { await subirArchivos(P, files, { etapa: 'registro', descripcion: 'Ficha técnica' }); toast('Ficha técnica adjuntada.', 'success'); recargar(); }
    catch (err) { toast(errMsg(err), 'error'); }
  });
  await montarParametrosPrueba(pane.querySelector('#rg-par'), P, recargar);
}

// ---------- Seguimiento ----------
const SEG_ICO = { nota: 'message-square', estado: 'flag', sistema: 'cpu' };
async function tabSeguimiento(pane) {
  const { data, error } = await sb.from('v_seguimiento_prubind').select('id, tipo, texto, created_at, usuario, foto_url').eq('prueba_id', P.id)
    .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(400);
  if (error) throw error;
  pane.innerHTML = `<div class="card">${cardHead('Seguimiento', 'Notas del equipo y eventos registrados automáticamente (usuario, fecha y hora).')}
    <form class="note-form" id="seg-form" novalidate>
      <div class="field" style="margin:0"><label for="seg-txt" class="sr-only">Nueva nota</label>
        <textarea id="seg-txt" name="texto" maxlength="2000" rows="2" required placeholder="Nota, acuerdo u observación…" data-counter></textarea></div>
      <button class="btn turq" type="submit">${icon('send')} Agregar nota</button></form>
    ${data.length ? `<ol class="timeline seg-fotos">${data.map((s) => `<li class="tl-${s.tipo}">
      <span class="tl-who">${s.usuario ? avatarHTML(s.usuario, s.foto_url, 'sm') : `<span class="tl-ico">${icon('cpu')}</span>`}<span class="tl-badge">${icon(SEG_ICO[s.tipo] || 'dot')}</span></span>
      <div class="tl-body"><div class="tl-head"><b>${esc(s.usuario || 'Sistema')}</b><span>${fmtDateTime(s.created_at)}</span></div><p>${esc(s.texto)}</p></div></li>`).join('')}</ol>`
      : vacio('Sin seguimiento.')}</div>`;
  refreshIcons();
  pane.querySelector('#seg-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    if (!checkForm(f)) return;
    const b = f.querySelector('button[type=submit]'); if (b.disabled) return; b.disabled = true;
    try {
      const { data: nota } = must(await sb.from('seguimiento_prubind').insert({ prueba_id: P.id, texto: f.elements.texto.value.trim(), tipo: 'nota' }).select('id').single());
      avisar('nota', P.id, { seguimiento_id: nota.id });   // aviso a todos los involucrados
      toast('Nota agregada. Se avisó a los involucrados.', 'success'); refrescar('seguimiento'); }
    catch (err) { toast(errMsg(err), 'error'); b.disabled = false; }
  });
}

