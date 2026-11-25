import { test } from 'node:test';
import assert from 'node:assert/strict';
import { auditar, normalizarUrl, puntuar, ipv4Privada, ipv6Privada, calificacion } from '../src/auditor.js';

// fetch falso: DNS público y respuestas configurables por URL
function fetchFalso(rutas, ips = { A: ['93.184.216.34'], AAAA: [] }) {
  return async (url) => {
    if (url.startsWith('https://cloudflare-dns.com/') || url.startsWith('https://dns.google/')) {
      const tipo = new URL(url).searchParams.get('type');
      const Answer = (ips[tipo] || []).map((data) => ({ type: tipo === 'A' ? 1 : 28, data }));
      return new Response(JSON.stringify({ Answer }), { headers: { 'content-type': 'application/dns-json' } });
    }
    const r = rutas[url];
    if (!r) throw new TypeError('fetch failed');
    return new Response(null, { status: r.estado || 200, headers: r.headers || {} });
  };
}

const PERFECTAS = {
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
  'content-security-policy': "default-src 'self'; script-src 'self'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=()',
};

test('normaliza dominios sin esquema a https', () => {
  assert.equal(normalizarUrl('  ejemplo.com ').toString(), 'https://ejemplo.com/');
});

test('rechaza destinos internos y esquemas raros (SSRF)', () => {
  for (const malo of ['localhost', 'http://127.0.0.1', 'http://10.0.0.5', 'http://192.168.1.1', 'http://169.254.169.254/latest',
    'file:///etc/passwd', 'ftp://ejemplo.com', 'http://[::1]/', 'http://router.local', 'http://user:pw@ejemplo.com',
    'http://ejemplo.com:22', 'intranet']) {
    assert.throws(() => normalizarUrl(malo), undefined, malo);
  }
});

test('clasifica IPs privadas', () => {
  assert.ok(ipv4Privada('172.20.1.1'));
  assert.ok(!ipv4Privada('8.8.8.8'));
  assert.ok(ipv6Privada('fd00::1'));
  assert.ok(ipv6Privada('::ffff:127.0.0.1'));
  assert.ok(!ipv6Privada('2606:4700::1111'));
});

test('rechaza dominios cuyo DNS apunta a red privada', async () => {
  const f = fetchFalso({}, { A: ['10.1.2.3'], AAAA: [] });
  await assert.rejects(auditar('trampa.ejemplo.com', { fetchImpl: f }), { codigo: 'ip_privada' });
});

test('rechaza una redirección hacia la red interna', async () => {
  const f = fetchFalso({ 'https://ejemplo.com/': { estado: 302, headers: { location: 'http://127.0.0.1/admin' } } });
  await assert.rejects(auditar('ejemplo.com', { fetchImpl: f }), { codigo: 'ip_privada' });
});

test('una web con todo bien saca un 10', async () => {
  const f = fetchFalso({
    'https://ejemplo.com/': { headers: PERFECTAS },
    'http://ejemplo.com/': { estado: 301, headers: { location: 'https://ejemplo.com/' } },
  });
  const r = await auditar('ejemplo.com', { fetchImpl: f });
  assert.equal(r.nota, 10);
  assert.equal(r.calificacion, 'Sobresaliente');
});

test('una web sin cabeceras suspende', async () => {
  const f = fetchFalso({
    'https://ejemplo.com/': { headers: { server: 'Apache/2.4.41', 'x-powered-by': 'PHP/7.4', 'set-cookie': 'id=1' } },
  });
  const r = await auditar('ejemplo.com', { fetchImpl: f });
  assert.equal(r.calificacion, 'Insuficiente');
  assert.equal(r.checks.find((c) => c.id === 'fugas').estado, 'mal');
  assert.equal(r.checks.find((c) => c.id === 'cookies').estado, 'mal');
  // https sin redirección http comprobable cuenta como servido por https
  assert.equal(r.checks.find((c) => c.id === 'https').puntos, 1.5);
});

test('sigue redirecciones y mide la página final', async () => {
  const f = fetchFalso({
    'https://ejemplo.com/': { estado: 301, headers: { location: 'https://www.ejemplo.com/' } },
    'https://www.ejemplo.com/': { headers: PERFECTAS },
  });
  const r = await auditar('ejemplo.com', { fetchImpl: f });
  assert.equal(r.url, 'https://www.ejemplo.com/');
  assert.equal(r.redirecciones, 1);
});

test('CSP con unsafe-inline puntúa a medias', () => {
  const h = new Headers({ 'content-security-policy': "default-src 'self' 'unsafe-inline'" });
  const c = puntuar(h, { finalHttps: true, redirigeHttp: true }).checks.find((x) => x.id === 'csp');
  assert.equal(c.puntos, 1);
});

test('las calificaciones siguen la escala española', () => {
  assert.deepEqual([4.9, 5, 6.2, 8.9, 9].map(calificacion), ['Insuficiente', 'Suficiente', 'Bien', 'Notable', 'Sobresaliente']);
});
