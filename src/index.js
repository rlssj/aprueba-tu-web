import { auditar, ErrorAuditoria } from './auditor.js';

const CABECERAS_API = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
};

const json = (datos, estado = 200, extra = {}) =>
  new Response(JSON.stringify(datos), { status: estado, headers: { ...CABECERAS_API, ...extra } });

const log = (datos) => console.log(JSON.stringify(datos));

async function analizar(request, env, ctx, fetchImpl) {
  if (request.method !== 'GET') return json({ error: 'metodo', mensaje: 'Usa GET.' }, 405, { allow: 'GET' });

  const entrada = new URL(request.url).searchParams.get('url');

  // 10 análisis por minuto y visitante. La IP solo se usa como clave del contador, no se guarda.
  if (env.LIMITADOR) {
    const ip = request.headers.get('cf-connecting-ip') || 'anonimo';
    const { success } = await env.LIMITADOR.limit({ key: ip });
    if (!success) {
      return json({ error: 'limite', mensaje: 'Has hecho muchos análisis seguidos. Espera un minuto.' }, 429, { 'retry-after': '60' });
    }
  }

  // Caché de 10 minutos por URL pedida, para no machacar a la web analizada.
  const cache = caches.default;
  const clave = new Request(`https://cache.aprueba-tu-web/v2/analizar?url=${encodeURIComponent((entrada || '').trim().toLowerCase())}`);
  const guardada = await cache.match(clave);
  if (guardada) return json(await guardada.json(), 200, { 'x-cache': 'HIT' });

  try {
    const resultado = await auditar(entrada, { fetchImpl });
    log({ evento: 'analisis', host: resultado.host, nota: resultado.nota });
    ctx.waitUntil(
      cache.put(clave, new Response(JSON.stringify(resultado), { headers: { 'cache-control': 'public, max-age=600' } })),
    );
    return json(resultado);
  } catch (e) {
    if (e instanceof ErrorAuditoria) {
      log({ evento: 'rechazo', codigo: e.codigo });
      return json({ error: e.codigo, mensaje: e.message }, e.estado);
    }
    log({ evento: 'fallo', mensaje: String(e?.message || e) });
    return json({ error: 'interno', mensaje: 'Algo ha fallado de nuestro lado. Prueba otra vez.' }, 500);
  }
}

const CABECERAS_WEB = {
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
  'content-security-policy': "default-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
};

async function servir(request, env, ctx) {
  const url = new URL(request.url);
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';

  // Todo el tráfico http se manda a https
  if (url.protocol === 'http:' && !local) {
    url.protocol = 'https:';
    return Response.redirect(url.toString(), 301);
  }

  if (url.pathname === '/api/analizar') {
    // Un Worker no puede pedirse a sí mismo por la red: si alguien analiza esta web,
    // la petición se resuelve aquí dentro y se mide la respuesta real.
    const propio = url.hostname;
    const fetchImpl = (destino, init) =>
      new URL(destino).hostname === propio ? servir(new Request(destino, init), env, ctx) : fetch(destino, init);
    return analizar(request, env, ctx, fetchImpl);
  }
  if (url.pathname.startsWith('/api/')) return json({ error: 'no_existe', mensaje: 'Ruta desconocida.' }, 404);

  const res = await env.ASSETS.fetch(request);
  const conCabeceras = new Response(res.body, res);
  for (const [k, v] of Object.entries(CABECERAS_WEB)) conCabeceras.headers.set(k, v);
  return conCabeceras;
}

export default {
  fetch: servir,
};
