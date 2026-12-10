import { supabase } from '../core/supabase.js';
import { requireSession } from '../core/auth.js';
import { montarLayout } from '../core/layout.js';
import { hoyUY, esc } from '../core/util.js';

const norm = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const fmt = (f) => f.split('-').reverse().join('/');
const pesos = (n) => '$ ' + Number(n).toLocaleString('es-UY');
const conSigno = (n) => (n < 0 ? '− ' : '') + pesos(Math.abs(n));
const plural = (n, s, p) => `${n} ${n === 1 ? s : p}`;
// Rango [inicio, inicio del mes siguiente) para filtrar por mes
const rangoMes = (ym) => {
  const [y, m] = ym.split('-').map(Number);
  const sig = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
  return [`${ym}-01`, sig];
};

const MESES = Array.from({ length: 12 }, (_, i) => { const n = new Date(2000, i, 1).toLocaleDateString('es-UY', { month: 'long' }); return n[0].toUpperCase() + n.slice(1); });

// tipo -> [etiqueta, clase del badge, dónde se gestiona (null = se edita acá)]
const TIPOS = {
  cuota: ['Cuota', 'b-ok', 'Cobranzas y pagos'],
  cumple: ['Cumpleaños', 'b-ok', 'Cumpleaños'],
  camp: ['Campamento', 'b-ok', 'Campamentos'],
  puntual: ['Puntual', 'b-pronto', null],
  egreso: ['Egreso', 'b-venc', null],
};
// El tipo sale de qué fila está enlazada al movimiento (no de la descripción)
const tipoDe = (m) => m.cuota.length ? 'cuota' : m.cumpleanos.length ? 'cumple' : m.inscripcion_a_camp.length ? 'camp' : m.ingreso ? 'puntual' : 'egreso';

const session = await requireSession();
if (session) iniciar(session);

async function iniciar(session) {
  const main = montarLayout('finanzas.html', session);
  document.body.classList.remove('oculto');
  main.innerHTML = `
    <div class="cabecera"><h1>Ingresos y egresos</h1><button class="btn" id="nuevo">Nuevo movimiento</button></div>
    <p id="aviso" class="error" role="alert" hidden></p>
    <div class="filtros">
      <label>Año<input type="number" id="anio" min="2000" max="2100" step="1" placeholder="Todos" style="width:7rem"></label>
      <label>Mes<select id="mes" style="width:auto"><option value="">Todo el año</option>${MESES.map((n, i) => `<option value="${String(i + 1).padStart(2, '0')}">${n}</option>`).join('')}</select></label>
      <input type="search" id="buscar" placeholder="Buscar en la descripción" aria-label="Buscar en la descripción">
    </div>
    <div class="kpis" id="kpis"></div>
    <div class="filtros" id="chips"></div>
    <p id="resumen" class="ayuda"></p>
    <div class="tabla-caja"><table class="tabla"><thead><tr><th>Fecha</th><th>Descripción</th><th>Tipo</th><th>Monto</th><th></th></tr></thead><tbody id="filas"></tbody></table></div>
    <dialog id="dlg"><form id="form"></form></dialog>`;

  const $ = (id) => main.querySelector('#' + id);
  const aviso = $('aviso'), tbody = $('filas'), dlg = $('dlg'), form = $('form');
  const avisar = (t) => { aviso.textContent = t; aviso.hidden = !t; };
  let movs = [], filtro = 'todos', editando = null, etqPeriodo = 'mes', seq = 0;
  $('anio').value = hoyUY().slice(0, 4); $('mes').value = hoyUY().slice(5, 7);

  // Período elegido: rango [desde, hasta) o null si son todos los años; null total si el año es inválido
  function periodo() {
    const y = $('anio').value.trim(), m = $('mes').value;
    if (!y) return { rango: null, etq: 'total' };
    if (!/^\d{4}$/.test(y)) return null;
    return m ? { rango: rangoMes(`${y}-${m}`), etq: 'mes' } : { rango: [`${y}-01-01`, `${Number(y) + 1}-01-01`], etq: 'año' };
  }

  // Supabase corta en 1000 filas por consulta: se pide por páginas para que los totales no queden incompletos
  async function traer(rango) {
    const PAG = 1000, filas = [];
    for (let desde = 0; ; desde += PAG) {
      let q = supabase.from('ingreso_egreso').select('id,descripcion,monto,ingreso,fecha,cuota(id),cumpleanos(id),inscripcion_a_camp(id)');
      if (rango) q = q.gte('fecha', rango[0]).lt('fecha', rango[1]);
      const { data, error } = await q.order('fecha', { ascending: false }).order('id', { ascending: false }).range(desde, desde + PAG - 1);
      if (error) throw error;
      filas.push(...data);
      if (data.length < PAG) return filas;
    }
  }

  async function cargar() {
    const p = periodo();
    if (!p) return avisar('Ingresá un año de 4 cifras, o dejalo vacío para ver todos los años.');
    const mi = ++seq;
    try {
      const data = await traer(p.rango);
      if (mi !== seq) return;   // llegó una respuesta vieja: ya se pidió otro período
      avisar('');
      etqPeriodo = p.etq;
      movs = data.map((m) => ({ ...m, tipo: tipoDe(m) }));
      render();
    } catch (error) {
      console.error(error);
      avisar('No se pudieron cargar los movimientos. Revisá la conexión e intentá de nuevo.');
    }
  }

  function render() {
    const q = norm($('buscar').value);
    const suma = (l, ing) => l.filter((m) => m.ingreso === ing).reduce((s, m) => s + m.monto, 0);
    // KPIs = saldo del mes completo (RF-18), no dependen del chip elegido
    const ing = suma(movs, true), egr = suma(movs, false), saldo = ing - egr;
    $('kpis').innerHTML = `<div class="kpi">Ingresos<b>${pesos(ing)}</b></div>
      <div class="kpi">Egresos<b>${pesos(egr)}</b></div>
      <div class="kpi${saldo < 0 ? ' rojo' : ''}">Saldo ${{ mes: 'del mes', 'año': 'del año', total: 'total' }[etqPeriodo]}<b>${conSigno(saldo)}</b></div>`;
    const cont = (t) => t === 'todos' ? movs.length : movs.filter((m) => m.tipo === t).length;
    $('chips').innerHTML = [['todos', 'Todos'], ['cuota', 'Cuotas'], ['cumple', 'Cumpleaños'], ['camp', 'Campamentos'], ['puntual', 'Puntuales'], ['egreso', 'Egresos']]
      .map(([k, t]) => `<button class="chip" data-f="${k}" aria-pressed="${k === filtro}">${t} (${cont(k)})</button>`).join('');
    const lista = movs.filter((m) => (filtro === 'todos' || m.tipo === filtro) && (!q || norm(m.descripcion).includes(q)));
    $('resumen').textContent = lista.length
      ? `${plural(lista.length, 'movimiento', 'movimientos')}: ingresos ${pesos(suma(lista, true))} - egresos ${pesos(suma(lista, false))}`
      : '';
    tbody.innerHTML = lista.length ? lista.map((m) => {
      const [etq, clase, gestion] = TIPOS[m.tipo];
      const monto = m.ingreso
        ? `<b style="color:var(--verde)">+ ${pesos(m.monto)}</b>` : `<b style="color:var(--rojo)">− ${pesos(m.monto)}</b>`;
      // Los enlazados a cuota/cumpleaños/campamento no se tocan acá: se gestionan desde su módulo
      const acc = gestion
        ? `<small>Se gestiona en ${gestion}</small>`
        : `<button class="btn-sec" data-a="editar" data-id="${m.id}">Editar</button> <button class="btn-peligro" data-a="eliminar" data-id="${m.id}">Eliminar</button>`;
      return `<tr><td>${fmt(m.fecha)}</td><td>${esc(m.descripcion)}</td><td><span class="${clase}">${etq}</span></td><td>${monto}</td><td class="acc">${acc}</td></tr>`;
    }).join('') : `<tr><td colspan="5" class="vacio">${movs.length ? 'No hay movimientos que coincidan con el filtro.' : 'No hay movimientos en este período.'}</td></tr>`;
  }

  function abrir(m) {
    editando = m?.id ?? null;
    form.innerHTML = `<h2>${editando ? 'Editar movimiento' : 'Nuevo movimiento'}</h2><div class="grid2">
      <label class="ancho">Tipo<select name="tipo" required>
        <option value="ingreso"${m && !m.ingreso ? '' : ' selected'}>Ingreso puntual</option>
        <option value="egreso"${m && !m.ingreso ? ' selected' : ''}>Egreso</option></select></label>
      <label class="ancho">Descripción<input name="descripcion" value="${esc(m?.descripcion)}" required maxlength="200">
        <span class="ayuda">Ej.: "Matrícula - Nombre del alumno", "Sueldo - Profesor", "Pago de cancha"</span></label>
      <label>Monto ($)<input name="monto" type="number" min="1" step="1" value="${esc(m?.monto)}" required></label>
      <label>Fecha<input name="fecha" type="date" value="${esc(m?.fecha ?? hoyUY())}" required></label></div>
      <p id="dlg-error" class="error" role="alert" hidden></p>
      <div class="acciones"><button type="button" class="btn-sec" data-cerrar>Cancelar</button><button class="btn" id="guardar">Guardar</button></div>`;
    dlg.showModal();
  }

  form.addEventListener('click', (e) => { if (e.target.closest('[data-cerrar]')) dlg.close(); });
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const fd = new FormData(form), btn = form.querySelector('#guardar'), err = form.querySelector('#dlg-error');
    const falla = (t) => { err.textContent = t; err.hidden = false; };
    const monto = Number(fd.get('monto')), descripcion = fd.get('descripcion').trim(), fecha = fd.get('fecha');
    if (!descripcion) return falla('Ingresá una descripción.');
    if (!Number.isInteger(monto) || monto < 1) return falla('El monto debe ser un número entero mayor a 0.');
    const datos = { descripcion, monto, ingreso: fd.get('tipo') === 'ingreso', fecha };
    btn.disabled = true;
    const { error } = editando
      ? await supabase.from('ingreso_egreso').update(datos).eq('id', editando)
      : await supabase.from('ingreso_egreso').insert(datos);
    btn.disabled = false;
    if (error) { console.error(error); return falla('No se pudo guardar. Revisá los datos e intentá de nuevo.'); }
    dlg.close();
    // Si el período mostrado no lo incluye, se ajusta al del movimiento guardado
    const [fy, fm] = fecha.split('-');
    if ($('anio').value.trim()) $('anio').value = fy;
    if ($('mes').value) $('mes').value = fm;
    cargar();
  });

  tbody.addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-a]'); if (!b) return;
    const m = movs.find((x) => x.id === Number(b.dataset.id));
    if (!m || TIPOS[m.tipo][2]) return;   // seguro: nunca tocar movimientos enlazados
    if (b.dataset.a === 'editar') return abrir(m);
    if (!confirm(`¿Eliminar "${m.descripcion}" (${pesos(m.monto)})? Esta acción no se puede deshacer.`)) return;
    const { error } = await supabase.from('ingreso_egreso').delete().eq('id', m.id);
    if (error) { console.error(error); return avisar('No se pudo eliminar el movimiento.'); }
    cargar();
  });

  $('nuevo').addEventListener('click', () => abrir(null));
  $('chips').addEventListener('click', (e) => { const b = e.target.closest('[data-f]'); if (b) { filtro = b.dataset.f; render(); } });
  $('buscar').addEventListener('input', render);
  $('mes').addEventListener('change', cargar);
  $('anio').addEventListener('change', () => {
    const sinAnio = !$('anio').value.trim();
    $('mes').disabled = sinAnio;          // sin año = todos los años: el mes no aplica
    if (sinAnio) $('mes').value = '';
    cargar();
  });
  cargar();
}
