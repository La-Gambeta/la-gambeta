import { supabase } from '../core/supabase.js';
import { requireSession, nombreUsuario } from '../core/auth.js';
import { montarLayout } from '../core/layout.js';
import { hoyUY, sumarDias, diasEntre, esc } from '../core/util.js';
import { urlsFotos, avatar } from '../core/fotos.js';

const wa = (t) => { const d = t.replace(/\D/g, ''); return d.startsWith('598') ? d : '598' + d.replace(/^0/, ''); };
const fmt = (f) => f.split('-').reverse().join('/');
const hora = (h) => h.slice(0, 5);
const plural = (n, s, p) => `${n} ${n === 1 ? s : p}`;
const diaSemana = (f) => new Date(f + 'T12:00:00').toLocaleDateString('es-UY', { weekday: 'short', day: '2-digit', month: '2-digit' });
const cuando = (hoy, f) => { const d = diasEntre(hoy, f); return d === 0 ? 'Hoy' : d === 1 ? 'Mañana' : `En ${d} días`; };

const session = await requireSession();
if (session) {
  const main = montarLayout('index.html', session);
  document.body.classList.remove('oculto');
  main.innerHTML = `<h1>Hola, ${esc(nombreUsuario(session))}</h1>
    <p class="sub">Esto es lo que necesita tu atención.</p>
    <div class="dash">
      <section id="carnets" aria-live="polite">Cargando carnets…</section>
      <section class="panel" aria-live="polite"><h2>Próximos eventos</h2><div id="eventos">Cargando eventos…</div></section>
    </div>`;
  // Cada mitad carga por su lado: si una falla, la otra se sigue viendo
  cargarCarnets(main.querySelector('#carnets'));
  cargarEventos(main.querySelector('#eventos'));
}

// Alumnos activos con carnet vencido o que vence dentro del umbral configurado
async function cargarCarnets(el) {
  try {
    const hoy = hoyUY();
    const { data: cfg, error: e1 } = await supabase.from('configuracion').select('dias_alerta_carnet').single();
    if (e1) throw e1;
    const dias = cfg.dias_alerta_carnet;
    const { data, error } = await supabase.from('alumno')
      .select('id,nombre,tel_tutor,f_venc_carnet,foto_perfil,categoria(descripcion)')
      .eq('estado', true).lte('f_venc_carnet', sumarDias(hoy, dias)).order('f_venc_carnet');
    if (error) throw error;
    const fotos = await urlsFotos(data.map((a) => a.foto_perfil));

    if (!data.length) { el.innerHTML = `<div class="ok">Todos los carnets están al día (alerta a ${dias} días).</div>`; return; }
    const dia = (n) => `${n} día${n === 1 ? '' : 's'}`;
    const filas = data.map((a) => {
      const d = diasEntre(hoy, a.f_venc_carnet);
      const txt = d < 0 ? `Vencido hace ${dia(-d)}` : d === 0 ? 'Vence hoy' : `Vence en ${dia(d)}`;
      return `<div class="fila"><span class="persona">${avatar(a.nombre, fotos.get(a.foto_perfil))}<span>${esc(a.nombre)}<small>${esc(a.categoria?.descripcion)} - Tutor: ${esc(a.tel_tutor)} <a href="https://wa.me/${wa(a.tel_tutor)}" target="_blank" rel="noopener">WhatsApp</a></small></span></span>
        <span class="estado${d >= 0 ? ' pronto' : ''}">${txt}</span></div>`;
    }).join('');
    el.innerHTML = `<div class="alerta"><h2>${data.length} carnet${data.length === 1 ? '' : 's'} de salud vencido${data.length === 1 ? '' : 's'} o por vencer</h2>
      <p class="sub">La alerta avisa ${dia(dias)} antes del vencimiento. <a href="configuracion.html">Cambiar</a></p>${filas}</div>`;
  } catch (e) {
    console.error(e);
    el.innerHTML = '<p class="error">No se pudieron cargar los carnets. Revisá la conexión e intentá de nuevo.</p>';
  }
}

// Cumpleaños reservados y campamentos próximos o en curso, mezclados y ordenados por fecha (máx. 8)
async function cargarEventos(el) {
  try {
    const hoy = hoyUY();
    const [cu, ca] = await Promise.all([
      supabase.from('cumpleanos').select('id,fecha,hora_inicio,hora_fin,pagado,alumno(nombre,foto_perfil)').gte('fecha', hoy).order('fecha').order('hora_inicio').limit(8),
      supabase.from('campamento').select('id,descripcion,fechainicio,fechafin,cupo,inscripcion_a_camp(id)').gte('fechafin', hoy).order('fechainicio').limit(8),
    ]);
    if (cu.error) throw cu.error;
    if (ca.error) throw ca.error;
    const fotos = await urlsFotos(cu.data.map((c) => c.alumno?.foto_perfil));

    const items = [
      ...cu.data.map((c) => ({ clave: c.fecha, orden: 1, html: `<div class="ev">
        <span class="persona">${avatar(c.alumno?.nombre, fotos.get(c.alumno?.foto_perfil))}<span><span class="ev-tipo">Cumpleaños</span>${esc(c.alumno?.nombre)}<small>${diaSemana(c.fecha)} - ${hora(c.hora_inicio)} a ${hora(c.hora_fin)}</small></span></span>
        <span class="ev-der"><b class="ev-cuando${c.fecha === hoy ? ' hoy' : ''}">${cuando(hoy, c.fecha)}</b>
          <span class="ev-pill ${c.pagado ? 'ev-ok' : 'ev-pend'}">${c.pagado ? 'Pagado' : 'Sin cobrar'}</span></span></div>` })),
      ...ca.data.map((c) => {
        const enCurso = c.fechainicio <= hoy, n = c.inscripcion_a_camp.length;
        return { clave: enCurso ? hoy : c.fechainicio, orden: 0, html: `<div class="ev">
          <span><span class="ev-tipo">Campamento</span>${esc(c.descripcion)}<small>${fmt(c.fechainicio)} al ${fmt(c.fechafin)} - ${plural(n, 'inscripto', 'inscriptos')} de ${c.cupo}</small></span>
          <span class="ev-der"><b class="ev-cuando${enCurso ? ' hoy' : ''}">${enCurso ? 'En curso' : cuando(hoy, c.fechainicio)}</b></span></div>` };
      }),
    ].sort((a, b) => a.clave.localeCompare(b.clave) || a.orden - b.orden).slice(0, 8);

    el.innerHTML = (items.length
      ? `<div class="ev-lista">${items.map((i) => i.html).join('')}</div>`
      : '<p class="sub">No hay cumpleaños ni campamentos próximos.</p>')
      + '<p class="ev-pie"><a href="cumpleanos.html">Ver cumpleaños</a> - <a href="campamentos.html">Ver campamentos</a></p>';
  } catch (e) {
    console.error(e);
    el.innerHTML = '<p class="error">No se pudieron cargar los eventos. Revisá la conexión e intentá de nuevo.</p>';
  }
}
