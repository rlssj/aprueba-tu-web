// Analiza una lista de dominios (uno por línea) y guarda resultados + resumen.
// Uso: node scripts/escanear.mjs datos/ibex35.txt
import { readFile, writeFile } from 'node:fs/promises';
import { auditar } from '../src/auditor.js';

const archivo = process.argv[2] || 'datos/ibex35.txt';
const dominios = (await readFile(archivo, 'utf8')).split('\n').map((s) => s.trim()).filter(Boolean);
const resultados = [];
const cola = [...dominios];

async function trabajador() {
  while (cola.length) {
    const d = cola.shift();
    try {
      const r = await auditar(d);
      resultados.push({ dominio: d, nota: r.nota, calificacion: r.calificacion, checks: Object.fromEntries(r.checks.map((c) => [c.id, c.estado])) });
      console.log(`${String(r.nota).padStart(4)}  ${r.calificacion.padEnd(13)} ${d}`);
    } catch (e) {
      resultados.push({ dominio: d, error: e.codigo || e.message });
      console.log(`  --  error (${e.codigo || e.message}) ${d}`);
    }
  }
}
await Promise.all(Array.from({ length: 5 }, trabajador));

const ok = resultados.filter((r) => r.nota != null);
const pct = (n) => Math.round((n / ok.length) * 100);
const ids = ['https', 'hsts', 'csp', 'marcos', 'nosniff', 'referrer', 'permisos', 'cookies', 'fugas'];
const resumen = {
  fecha: new Date().toISOString().slice(0, 10),
  analizadas: ok.length,
  errores: resultados.length - ok.length,
  media: Math.round((ok.reduce((s, r) => s + r.nota, 0) / ok.length) * 10) / 10,
  suspenden: pct(ok.filter((r) => r.nota < 5).length),
  sobresaliente: pct(ok.filter((r) => r.nota >= 9).length),
  porCalificacion: Object.fromEntries(['Insuficiente', 'Suficiente', 'Bien', 'Notable', 'Sobresaliente'].map((c) => [c, ok.filter((r) => r.calificacion === c).length])),
  fallanPorCheck: Object.fromEntries(ids.map((id) => [id, pct(ok.filter((r) => r.checks[id] !== 'ok').length)])),
};
const salida = archivo.replace(/\.txt$/, '');
await writeFile(`${salida}-resumen.json`, JSON.stringify(resumen, null, 2));
await writeFile(`${salida}-resultados.json`, JSON.stringify(resultados.sort((a, b) => a.dominio.localeCompare(b.dominio)), null, 2));
console.log(resumen);
