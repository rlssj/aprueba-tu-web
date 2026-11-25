// Núcleo del auditor: valida la URL, la descarga sin seguir redirecciones a ciegas
// y puntúa sus cabeceras de seguridad sobre 10. Funciona igual en Workers y en Node.

const UA = 'ApruebaTuWeb/1.0 (+https://github.com/rlssj/aprueba-tu-web)';
const MAX_SALTOS = 5;
const TIEMPO_MAX_MS = 8000;
const PUERTOS_OK = new Set(['', '80', '443', '8080', '8443']);
const SUFIJOS_INTERNOS = ['.localhost', '.local', '.internal', '.lan', '.home.arpa', '.intranet', '.corp'];

export class ErrorAuditoria extends Error {
  constructor(codigo, mensaje, estado = 422) {
    super(mensaje);
    this.codigo = codigo;
    this.estado = estado;
  }
}

// ---------- Validación (frontera de confianza: todo lo que llega del usuario) ----------

export function normalizarUrl(entrada) {
  if (typeof entrada !== 'string') throw new ErrorAuditoria('url_vacia', 'Escribe la dirección de una web.');
  let texto = entrada.trim();
  if (!texto) throw new ErrorAuditoria('url_vacia', 'Escribe la dirección de una web.');
  if (texto.length > 2048) throw new ErrorAuditoria('url_larga', 'Esa dirección es demasiado larga.');
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(texto)) texto = 'https://' + texto;

  let url;
  try {
    url = new URL(texto);
  } catch {
    throw new ErrorAuditoria('url_invalida', 'Eso no parece una dirección web válida.');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new ErrorAuditoria('protocolo', 'Solo se pueden revisar webs http o https.');
  }
  if (url.username || url.password) {
    throw new ErrorAuditoria('credenciales', 'Quita el usuario y la contraseña de la dirección.');
  }
  if (!PUERTOS_OK.has(url.port)) {
    throw new ErrorAuditoria('puerto', 'Solo se revisan los puertos web habituales (80, 443, 8080, 8443).');
  }
  comprobarHost(url.hostname);
  url.hash = '';
  return url;
}

function comprobarHost(host) {
  const h = host.toLowerCase().replace(/\.$/, '');
  if (h.startsWith('[')) throw new ErrorAuditoria('ip_privada', 'Escribe un dominio, no una dirección IPv6.');
  if (h === 'localhost' || SUFIJOS_INTERNOS.some((s) => h.endsWith(s))) {
    throw new ErrorAuditoria('ip_privada', 'Ese dominio apunta a una red interna.');
  }
  if (esIPv4(h)) {
    if (ipv4Privada(h)) throw new ErrorAuditoria('ip_privada', 'Esa dirección es de una red privada.');
    return;
  }
  if (!h.includes('.')) throw new ErrorAuditoria('url_invalida', 'Falta el dominio completo (por ejemplo, ejemplo.com).');
}

function esIPv4(h) {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(h);
}

export function ipv4Privada(ip) {
  const p = ip.split('.').map(Number);
  if (p.some((n) => n > 255)) return true;
  const [a, b] = p;
  return (
    a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19))
  );
}

export function ipv6Privada(ip) {
  const h = ip.toLowerCase();
  if (h === '::' || h === '::1') return true;
  if (h.startsWith('::ffff:')) {
    const v4 = h.slice(7);
    return esIPv4(v4) ? ipv4Privada(v4) : true;
  }
  return /^(fc|fd|fe8|fe9|fea|feb|ff)/.test(h) || h.startsWith('64:ff9b:') || h.startsWith('2001:db8:');
}

// Resuelve A y AAAA por DNS sobre HTTPS y rechaza el dominio si alguna IP es interna (SSRF).
// Si un resolutor no devuelve nada (pasa con DNS geolocalizados), se pregunta a otro.
const RESOLUTORES = ['https://cloudflare-dns.com/dns-query', 'https://dns.google/resolve'];

async function resolver(base, host, fetchImpl) {
  const respuestas = await Promise.all(
    ['A', 'AAAA'].map(async (tipo) => {
      const r = await fetchImpl(`${base}?name=${encodeURIComponent(host)}&type=${tipo}`, {
        headers: { accept: 'application/dns-json' },
        signal: AbortSignal.timeout(4000),
      });
      if (!r.ok) throw new Error(`dns ${r.status}`);
      return r.json();
    }),
  );
  return respuestas.flatMap((r) => (r.Answer || []).filter((a) => a.type === 1 || a.type === 28).map((a) => a.data));
}

async function comprobarDns(host, fetchImpl) {
  if (esIPv4(host)) return;
  let ips = [];
  let fallos = 0;
  for (const base of RESOLUTORES) {
    try {
      ips = await resolver(base, host, fetchImpl);
    } catch {
      fallos++;
      continue;
    }
    if (ips.length) break;
  }
  if (fallos === RESOLUTORES.length) throw new ErrorAuditoria('dns', 'No se ha podido comprobar el dominio. Prueba otra vez.', 502);
  if (ips.length === 0) throw new ErrorAuditoria('no_existe', 'Ese dominio no existe o no tiene servidor web.', 404);
  for (const ip of ips) {
    if (esIPv4(ip) ? ipv4Privada(ip) : ipv6Privada(ip)) {
      throw new ErrorAuditoria('ip_privada', 'Ese dominio apunta a una red privada.');
    }
  }
}

// ---------- Descarga: redirecciones manuales, cada salto validado de nuevo ----------

async function pedir(url, fetchImpl) {
  await comprobarDns(url.hostname, fetchImpl);
  const res = await fetchImpl(url.toString(), {
    method: 'GET',
    redirect: 'manual',
    headers: { 'user-agent': UA, accept: 'text/html,*/*;q=0.8' },
    signal: AbortSignal.timeout(TIEMPO_MAX_MS),
  });
  // Solo interesan las cabeceras: no se lee el cuerpo.
  try { await res.body?.cancel(); } catch { /* ya cerrado */ }
  return res;
}

async function seguir(urlInicial, fetchImpl, maxSaltos = MAX_SALTOS) {
  let url = urlInicial;
  const cadena = [];
  for (let i = 0; i <= maxSaltos; i++) {
    const res = await pedir(url, fetchImpl);
    cadena.push({ url: url.toString(), estado: res.status });
    const destino = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && destino) {
      if (i === maxSaltos) throw new ErrorAuditoria('bucle', 'La web redirige demasiadas veces.', 502);
      url = normalizarUrl(new URL(destino, url).toString());
      continue;
    }
    return { res, url, cadena };
  }
  throw new ErrorAuditoria('bucle', 'La web redirige demasiadas veces.', 502);
}

function errorRed(e) {
  if (e instanceof ErrorAuditoria) return e;
  if (e?.name === 'TimeoutError' || e?.name === 'AbortError') {
    return new ErrorAuditoria('tiempo', 'La web ha tardado demasiado en responder.', 504);
  }
  return new ErrorAuditoria('sin_respuesta', 'No hemos podido conectar con esa web.', 502);
}

// ---------- Puntuación ----------

const r1 = (n) => Math.round(n * 100) / 100;

export function calificacion(nota) {
  if (nota < 5) return 'Insuficiente';
  if (nota < 6) return 'Suficiente';
  if (nota < 7) return 'Bien';
  if (nota < 9) return 'Notable';
  return 'Sobresaliente';
}

function parsearCsp(valor) {
  const d = new Map();
  for (const parte of valor.split(';')) {
    const [nombre, ...fuentes] = parte.trim().split(/\s+/);
    if (nombre && !d.has(nombre.toLowerCase())) d.set(nombre.toLowerCase(), fuentes.map((f) => f.toLowerCase()));
  }
  return d;
}

function obtenerCookies(headers) {
  if (typeof headers.getSetCookie === 'function') return headers.getSetCookie();
  const v = headers.get('set-cookie');
  return v ? v.split(/,(?=\s*[^;,=\s]+=)/) : [];
}

export function puntuar(headers, { finalHttps, redirigeHttp }) {
  const h = (n) => (headers.get(n) || '').trim();
  const checks = [];
  const add = (c) => checks.push({ ...c, puntos: r1(c.puntos), estado: c.puntos >= c.max ? 'ok' : c.puntos > 0 ? 'parcial' : 'mal' });

  // 1. HTTPS
  {
    let puntos = 0;
    let detalle;
    if (finalHttps && redirigeHttp !== false) { puntos = 1.5; detalle = 'Se sirve por HTTPS y la versión http redirige a https.'; }
    else if (finalHttps) { puntos = 1; detalle = 'Se sirve por HTTPS, pero la versión http no redirige a https.'; }
    else detalle = 'La web se sirve sin cifrar (http).';
    add({ id: 'https', nombre: 'HTTPS', max: 1.5, puntos, detalle,
      arreglo: 'Activa un certificado (Let\'s Encrypt es gratis) y redirige todo el tráfico http a https con un 301.' });
  }

  // 2. HSTS
  {
    const v = h('strict-transport-security');
    const edad = Number((/max-age\s*=\s*"?(\d+)/i.exec(v) || [])[1] || 0);
    let puntos = 0;
    let detalle = 'No hay cabecera Strict-Transport-Security.';
    if (!finalHttps) detalle = 'HSTS solo funciona sobre HTTPS.';
    else if (edad >= 15552000) { puntos = 1.5; detalle = `HSTS activo durante ${Math.round(edad / 86400)} días.`; }
    else if (edad > 0) { puntos = 0.75; detalle = `HSTS activo, pero solo ${Math.round(edad / 86400)} días (mínimo recomendado: 180).`; }
    add({ id: 'hsts', nombre: 'HSTS', max: 1.5, puntos, detalle,
      arreglo: 'Strict-Transport-Security: max-age=31536000; includeSubDomains' });
  }

  // 3. CSP
  const csp = h('content-security-policy');
  const dirs = csp ? parsearCsp(csp) : new Map();
  {
    let puntos = 0;
    let detalle = 'No hay Content-Security-Policy: nada frena un script inyectado (XSS).';
    if (csp) {
      const scripts = dirs.get('script-src') || dirs.get('default-src');
      const conNonce = scripts?.some((f) => f.startsWith("'nonce-") || f.startsWith("'sha") || f === "'strict-dynamic'");
      const debil = !scripts ||
        scripts.includes("'unsafe-eval'") ||
        (scripts.includes("'unsafe-inline'") && !conNonce) ||
        scripts.some((f) => f === '*' || f === 'http:' || f === 'https:' || f === 'data:');
      if (debil) { puntos = 1; detalle = 'Hay CSP, pero permite scripts en línea, eval o cualquier origen.'; }
      else { puntos = 2; detalle = 'CSP presente y restrictiva con los scripts.'; }
    } else if (h('content-security-policy-report-only')) {
      puntos = 0.5; detalle = 'La CSP está solo en modo informe: avisa, pero no bloquea nada.';
    }
    add({ id: 'csp', nombre: 'Content-Security-Policy', max: 2, puntos, detalle,
      arreglo: "Content-Security-Policy: default-src 'self'; script-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'self'" });
  }

  // 4. Clickjacking
  {
    const xfo = h('x-frame-options').toUpperCase();
    const fa = dirs.get('frame-ancestors');
    const ok = xfo === 'DENY' || xfo === 'SAMEORIGIN' || (fa && !fa.includes('*'));
    add({ id: 'marcos', nombre: 'Protección contra clickjacking', max: 1, puntos: ok ? 1 : 0,
      detalle: ok ? 'Otras webs no pueden meter esta dentro de un iframe.' : 'Cualquier web puede incrustar esta en un iframe invisible.',
      arreglo: "X-Frame-Options: DENY (o frame-ancestors 'self' en la CSP)" });
  }

  // 5. nosniff
  {
    const ok = h('x-content-type-options').toLowerCase() === 'nosniff';
    add({ id: 'nosniff', nombre: 'X-Content-Type-Options', max: 1, puntos: ok ? 1 : 0,
      detalle: ok ? 'El navegador no adivina tipos de archivo.' : 'El navegador puede interpretar un archivo subido como script.',
      arreglo: 'X-Content-Type-Options: nosniff' });
  }

  // 6. Referrer-Policy
  {
    const v = h('referrer-policy').toLowerCase();
    const ultima = v.split(',').map((s) => s.trim()).filter(Boolean).pop() || '';
    let puntos = 0;
    let detalle = 'Sin Referrer-Policy: se usa la del navegador.';
    if (ultima === 'unsafe-url' || ultima === 'no-referrer-when-downgrade') { puntos = 0.5; detalle = `La política "${ultima}" envía la URL completa a otras webs.`; }
    else if (ultima) { puntos = 1; detalle = `Política "${ultima}".`; }
    add({ id: 'referrer', nombre: 'Referrer-Policy', max: 1, puntos, detalle,
      arreglo: 'Referrer-Policy: strict-origin-when-cross-origin' });
  }

  // 7. Permissions-Policy
  {
    const ok = Boolean(h('permissions-policy'));
    add({ id: 'permisos', nombre: 'Permissions-Policy', max: 0.5, puntos: ok ? 0.5 : 0,
      detalle: ok ? 'Limita cámara, micrófono y demás APIs del navegador.' : 'No limita qué APIs del navegador (cámara, micro, ubicación) pueden usarse.',
      arreglo: 'Permissions-Policy: camera=(), microphone=(), geolocation=()' });
  }

  // 8. Cookies
  {
    const cookies = obtenerCookies(headers);
    let puntos = 1;
    let detalle = 'No crea cookies en la primera visita.';
    if (cookies.length) {
      let suma = 0;
      const faltan = new Set();
      for (const c of cookies) {
        const l = c.toLowerCase();
        const secure = /;\s*secure\b/.test(l);
        const httponly = /;\s*httponly\b/.test(l);
        const samesite = /;\s*samesite\s*=\s*(lax|strict|none)/.test(l);
        suma += (secure + httponly + samesite) / 3;
        if (!secure) faltan.add('Secure');
        if (!httponly) faltan.add('HttpOnly');
        if (!samesite) faltan.add('SameSite');
      }
      puntos = suma / cookies.length;
      detalle = faltan.size
        ? `${cookies.length} cookie${cookies.length > 1 ? 's' : ''}; a alguna le falta: ${[...faltan].join(', ')}.`
        : `${cookies.length} cookie${cookies.length > 1 ? 's' : ''}, todas con Secure, HttpOnly y SameSite.`;
    }
    add({ id: 'cookies', nombre: 'Cookies', max: 1, puntos, detalle,
      arreglo: 'Set-Cookie: sesion=...; Secure; HttpOnly; SameSite=Lax' });
  }

  // 9. Fugas de información
  {
    const fugas = [];
    const server = h('server');
    if (/\d/.test(server)) fugas.push(`Server: ${server}`);
    for (const n of ['x-powered-by', 'x-aspnet-version', 'x-aspnetmvc-version', 'x-generator']) {
      if (h(n)) fugas.push(`${n}: ${h(n)}`);
    }
    add({ id: 'fugas', nombre: 'Versiones a la vista', max: 0.5, puntos: fugas.length ? 0 : 0.5,
      detalle: fugas.length ? `Enseña qué software y versión usa (${fugas.join(' · ').slice(0, 120)}).` : 'No dice qué software ni qué versión usa.',
      arreglo: 'Quita X-Powered-By y la versión de la cabecera Server (expose_php = Off, server_tokens off).' });
  }

  const nota = r1(checks.reduce((s, c) => s + c.puntos, 0));
  const notaRedondeada = Math.round(nota * 10) / 10;
  return { nota: notaRedondeada, calificacion: calificacion(notaRedondeada), checks };
}

// ---------- Punto de entrada ----------

export async function auditar(entrada, { fetchImpl = fetch } = {}) {
  const url = normalizarUrl(entrada);
  let principal;
  try {
    principal = await seguir(url, fetchImpl);
  } catch (e) {
    // Muchos dominios solo responden con "www." delante: se prueba antes de rendirse.
    const err = errorRed(e);
    const sinWww = !url.hostname.startsWith('www.') && url.hostname.split('.').length === 2;
    if (!sinWww || !['no_existe', 'sin_respuesta', 'tiempo'].includes(err.codigo)) throw err;
    const conWww = new URL(url);
    conWww.hostname = 'www.' + url.hostname;
    try {
      principal = await seguir(conWww, fetchImpl);
    } catch {
      throw err;
    }
  }
  const finalHttps = principal.url.protocol === 'https:';

  // ¿La versión http redirige a https? (null = no se pudo comprobar)
  let redirigeHttp = null;
  try {
    const http = new URL(principal.url);
    http.protocol = 'http:';
    http.port = '';
    const r = await seguir(http, fetchImpl, 3);
    redirigeHttp = r.url.protocol === 'https:';
  } catch {
    redirigeHttp = null; // el puerto 80 cerrado no es un fallo
  }

  const resultado = puntuar(principal.res.headers, { finalHttps, redirigeHttp });
  return {
    url: principal.url.toString(),
    host: principal.url.hostname,
    estado: principal.res.status,
    redirecciones: principal.cadena.length - 1,
    ...resultado,
    fecha: new Date().toISOString(),
  };
}
