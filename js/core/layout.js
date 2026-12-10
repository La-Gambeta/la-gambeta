import { logout, nombreUsuario } from './auth.js';

export const NAV = [
  ['index.html', 'Inicio'], ['alumnos.html', 'Alumnos'], ['espera.html', 'Lista de espera'],
  ['cuotas.html', 'Generar cuotas'], ['cobranzas.html', 'Cobranzas y pagos'], ['profesores.html', 'Profesores'],
  ['categorias.html', 'Categorías'], ['campamentos.html', 'Campamentos'], ['cumpleanos.html', 'Cumpleaños'],
  ['finanzas.html', 'Ingresos y egresos'], ['configuracion.html', 'Configuración'],
];

// Dibuja menú + cabecera en #app y devuelve el <main> donde va el contenido de cada página
export function montarLayout(activo, session) {
  const links = NAV.map(([h, t]) => `<a href="${h}"${h === activo ? ' aria-current="page"' : ''}>${t}</a>`).join('');
  document.getElementById('app').innerHTML = `
    <div class="app">
      <aside class="nav" id="nav">
        <button class="nav-cerrar" id="nav-cerrar" aria-label="Cerrar menú">✕</button>
        <div class="marca"><span class="logo-caja"><img src="assets/logo.png" alt="" width="40" height="40"></span>
          <span>La Gambeta<small>Escuela de fútbol Paysandú</small></span></div>
        <nav>${links}</nav>
        <button class="salir" id="salir">Cerrar sesión</button>
      </aside>
      <div class="nav-fondo" id="nav-fondo"></div>
      <div class="main">
        <header class="top"><button class="menu-btn" id="menu" aria-controls="nav" aria-expanded="false"><span aria-hidden="true">☰</span> Menú</button>
          <span class="usuario" id="usuario"></span></header>
        <main id="contenido" tabindex="-1"></main>
      </div>
    </div>`;
  document.getElementById('usuario').textContent = nombreUsuario(session);
  document.getElementById('salir').addEventListener('click', logout);
  const app = document.querySelector('.app'), nav = document.getElementById('nav'), menu = document.getElementById('menu');
  const fondo = document.getElementById('nav-fondo'), cerrar = document.getElementById('nav-cerrar');
  const movil = window.matchMedia('(max-width: 900px)');
  const CLAVE = 'gambeta:menu-plegado';
  const plegadoGuardado = () => { try { return localStorage.getItem(CLAVE) === '1'; } catch { return false; } };
  const guardarPlegado = (v) => { try { localStorage.setItem(CLAVE, v ? '1' : '0'); } catch { /* sin almacenamiento: no se recuerda */ } };
  // En celular el menú es un panel que se abre y cierra; en PC se pliega y despliega (y se recuerda)
  const abierto = () => movil.matches ? nav.classList.contains('abierto') : !app.classList.contains('plegado');
  const sync = () => menu.setAttribute('aria-expanded', String(abierto()));
  function abrirMovil() {
    nav.classList.add('abierto'); fondo.classList.add('visible'); document.body.classList.add('menu-abierto');
    sync(); cerrar.focus();
  }
  function cerrarMovil(devolverFoco = true) {
    nav.classList.remove('abierto'); fondo.classList.remove('visible'); document.body.classList.remove('menu-abierto');
    sync(); if (devolverFoco) menu.focus();
  }
  menu.addEventListener('click', () => {
    if (movil.matches) return nav.classList.contains('abierto') ? cerrarMovil() : abrirMovil();
    const plegar = !app.classList.contains('plegado');
    app.classList.toggle('plegado', plegar); guardarPlegado(plegar); sync();
  });
  fondo.addEventListener('click', () => cerrarMovil());
  cerrar.addEventListener('click', () => cerrarMovil());
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && nav.classList.contains('abierto')) cerrarMovil(); });
  nav.addEventListener('click', (e) => { if (e.target.closest('a')) cerrarMovil(false); });
  movil.addEventListener('change', () => { cerrarMovil(false); sync(); });                  // al rotar o redimensionar
  window.addEventListener('pageshow', (e) => { if (e.persisted) cerrarMovil(false); });     // volver con "atrás"
  app.classList.toggle('plegado', plegadoGuardado());
  sync();
  return document.getElementById('contenido');
}
