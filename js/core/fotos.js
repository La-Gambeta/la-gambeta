import { supabase } from './supabase.js';
import { esc } from './util.js';

// Fotos de perfil de alumnos: bucket PRIVADO, comprimidas a ~50 KB, servidas con URLs firmadas
export const BUCKET_FOTOS = 'fotos-alumnos';
const OBJETIVO = 50 * 1024;          // tamaño máximo tras comprimir
const VIDA = 24 * 3600;              // vigencia de la URL firmada (segundos)
const CLAVE = 'gambeta:fotos';       // caché de URLs firmadas en localStorage

// Reduce y recomprime a JPEG hasta entrar en OBJETIVO (baja la calidad y, si hace falta, el tamaño)
export async function comprimirFoto(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    for (const lado of [480, 360, 280, 200]) {
      const k = Math.min(1, lado / Math.max(bmp.width, bmp.height));
      const cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.round(bmp.width * k));
      cv.height = Math.max(1, Math.round(bmp.height * k));
      const ctx = cv.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);   // PNG con transparencia -> fondo blanco
      ctx.drawImage(bmp, 0, 0, cv.width, cv.height);
      for (const q of [0.8, 0.7, 0.6, 0.5, 0.4]) {
        const blob = await new Promise((r) => cv.toBlob(r, 'image/jpeg', q));
        if (blob && blob.size <= OBJETIVO) return blob;
      }
    }
  } finally { bmp.close?.(); }
  throw new Error('No se pudo comprimir la foto a 50 KB');
}

// Comprime y sube; devuelve la RUTA guardada en alumno.foto_perfil
export async function subirFoto(file) {
  const blob = await comprimirFoto(file);
  const ruta = `${crypto.randomUUID()}.jpg`;
  const { error } = await supabase.storage.from(BUCKET_FOTOS).upload(ruta, blob, { contentType: 'image/jpeg', cacheControl: '31536000' });
  if (error) throw error;
  return ruta;
}
export const borrarFoto = (ruta) => ruta ? supabase.storage.from(BUCKET_FOTOS).remove([ruta]) : null;

const leer = () => { try { return JSON.parse(localStorage.getItem(CLAVE)) || {}; } catch { return {}; } };
const guardar = (o) => { try { localStorage.setItem(CLAVE, JSON.stringify(o)); } catch { /* sin caché, sigue andando */ } };

// Rutas -> Map(ruta, URL firmada). Firma en UN solo pedido y guarda las URLs: mientras la URL sea la misma,
// el navegador reutiliza la imagen en caché y no se vuelve a descargar en cada visita.
export async function urlsFotos(rutas) {
  const unicas = [...new Set(rutas.filter(Boolean))], mapa = new Map();
  if (!unicas.length) return mapa;
  const ahora = Date.now(), cache = leer(), faltan = [];
  for (const r of unicas) {
    const c = cache[r];
    if (c && c.exp > ahora + 3600_000) mapa.set(r, c.url); else faltan.push(r);
  }
  if (faltan.length) {
    const { data, error } = await supabase.storage.from(BUCKET_FOTOS).createSignedUrls(faltan, VIDA);
    if (error) console.error(error);
    else for (const f of data) if (f.signedUrl) { mapa.set(f.path, f.signedUrl); cache[f.path] = { url: f.signedUrl, exp: ahora + VIDA * 1000 }; }
    for (const k of Object.keys(cache)) if (cache[k].exp < ahora) delete cache[k];
    guardar(cache);
  }
  return mapa;
}

const iniciales = (n) => String(n ?? '').trim().split(/\s+/).slice(0, 2).map((p) => (p[0] ?? '').toUpperCase()).join('');
// Foto redonda, o las iniciales si no tiene foto
export const avatar = (nombre, url) => url
  ? `<img class="avatar" src="${esc(url)}" alt="" loading="lazy" decoding="async" width="40" height="40">`
  : `<span class="avatar avatar-ini" aria-hidden="true">${esc(iniciales(nombre))}</span>`;
