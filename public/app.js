// Aprueba tu web: interfaz. Sin dependencias y sin innerHTML con datos externos.
(() => {
  const doc = document.documentElement;
  doc.classList.add('js');
  const $ = (id) => document.getElementById(id);
  const fmt = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 2 });
  const fmtNota = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 });
  const reducido = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- Titular: cada línea sube desde su máscara ----------
  document.querySelectorAll('.titular .linea').forEach((linea, i) => {
    const dentro = document.createElement('span');
    dentro.className = 'linea-dentro';
    dentro.style.setProperty('--retraso', `${120 + i * 110}ms`);
    while (linea.firstChild) dentro.appendChild(linea.firstChild);
    linea.appendChild(dentro);
  });

  // ---------- Entradas por sección, en orden de lectura ----------
  const grupos = [
    ['.hueco-pie', '.entradilla', '.formulario'],
    ['.escalera li', '.archivo'],
    ['.ibex-titulo', '.ibex-texto p', '.libro-fila', '.acta'],
    ['.cabeceras-texto > *', '.respuesta'],
    ['.preguntas-titulo', '.preguntas details'],
    ['.cierre-titulo', '.cierre-invitacion .boton', '.cierre-enlaces li'],
  ];
  // Las celdas del acta se van llenando una a una
  document.querySelectorAll('.acta-celda').forEach((c, i) => { c.style.transitionDelay = `${300 + i * 35}ms`; });
  const observador = new IntersectionObserver((entradas) => {
    for (const e of entradas) {
      if (e.isIntersecting) {
        e.target.classList.add('visto');
        observador.unobserve(e.target);
        if (e.target.classList.contains('acta')) {
          setTimeout(() => e.target.querySelectorAll('.acta-celda').forEach((c) => { c.style.transitionDelay = ''; }), 1800);
        }
      }
    }
  }, { rootMargin: '0px 0px -8% 0px' });
  for (const grupo of grupos) {
    let n = 0;
    for (const sel of grupo) {
      document.querySelectorAll(sel).forEach((el) => {
        el.classList.add('aparece');
        el.style.setProperty('--retraso', `${Math.min(n++ * 75, 600)}ms`);
        observador.observe(el);
      });
    }
  }

  // El nombre gigante del pie sube cuando el pie entra (se observa el pie: el nombre está recortado)
  const marca = document.querySelector('.cierre-marca');
  if (marca) {
    marca.classList.add('aparece');
    new IntersectionObserver((e, o) => {
      if (e[0].isIntersecting) { marca.classList.add('visto'); o.disconnect(); }
    }, { threshold: 0.25 }).observe(document.querySelector('.cierre'));
  }

  // ---------- La barra toma la tinta del capítulo que pasa por debajo ----------
  const barra = $('barra');
  const capitulos = [...document.querySelectorAll('[data-tema]')];
  let pendiente = false;
  const pintarBarra = () => {
    pendiente = false;
    const y = barra.offsetHeight / 2;
    let actual = null;
    for (const c of capitulos) {
      const r = c.getBoundingClientRect();
      if (r.top <= y && r.bottom > y && (!actual || r.height < actual.getBoundingClientRect().height)) actual = c;
    }
    barra.dataset.sobre = actual ? actual.dataset.tema : 'claro';
  };
  addEventListener('scroll', () => { if (!pendiente) { pendiente = true; requestAnimationFrame(pintarBarra); } }, { passive: true });
  pintarBarra();

  // ---------- El hueco del titular enseña una nota real ----------
  const hueco = $('hueco');
  const huecoNota = $('hueco-nota');
  const huecoPie = $('hueco-pie');
  function ponerHueco(nota, pie) {
    huecoNota.textContent = fmtNota.format(nota);
    hueco.dataset.estado = nota < 5 ? 'suspenso' : 'aprobado';
    huecoNota.classList.remove('cambia');
    void huecoNota.offsetWidth;
    huecoNota.classList.add('cambia');
    if (pie) huecoPie.textContent = pie;
  }

  // ---------- Boletín ----------
  const fila = (check, i) => {
    const tr = document.createElement('tr');
    tr.className = 'boletin-fila';
    tr.style.animationDelay = reducido ? '0ms' : `${i * 70}ms`;

    const nombre = document.createElement('td');
    nombre.textContent = check.nombre;

    const nota = document.createElement('td');
    nota.className = `nota-${check.estado}`;
    nota.textContent = `${fmt.format(check.puntos)} / ${fmt.format(check.max)}`;

    const texto = document.createElement('td');
    const p = document.createElement('p');
    p.textContent = check.detalle;
    texto.appendChild(p);
    if (check.estado !== 'ok') {
      const det = document.createElement('details');
      det.className = 'arreglo';
      const s = document.createElement('summary');
      s.textContent = 'Cómo arreglarlo';
      const code = document.createElement('code');
      code.textContent = check.arreglo;
      det.append(s, code);
      texto.appendChild(det);
    }
    tr.append(nombre, nota, texto);
    return tr;
  };

  let ultimo = null;
  function pintarBoletin(r) {
    ultimo = r;
    $('b-host').textContent = r.host;
    $('b-fecha').textContent = `Evaluado el ${new Date(r.fecha).toLocaleString('es-ES', { dateStyle: 'long', timeStyle: 'short' })}`;
    $('b-nota').textContent = fmtNota.format(r.nota);
    $('b-calificacion').textContent = r.calificacion;
    $('b-nota').parentElement.dataset.estado = r.nota < 5 ? 'suspenso' : 'aprobado';
    const filas = $('b-filas');
    filas.replaceChildren(...r.checks.map(fila));
    const enlace = `${location.origin}/?url=${encodeURIComponent(r.host)}`;
    $('b-enlace').href = enlace;
    $('boletin').hidden = false;
  }

  // ---------- Formulario ----------
  const form = $('formulario');
  const input = $('url');
  const enviar = $('enviar');
  const aviso = $('aviso');

  async function analizar(direccion, { propia = false } = {}) {
    const r = await fetch(`/api/analizar?url=${encodeURIComponent(direccion)}`, { headers: { accept: 'application/json' } });
    let datos;
    try { datos = await r.json(); } catch { throw new Error('La respuesta no se ha podido leer. Prueba otra vez.'); }
    if (!r.ok) throw new Error(datos.mensaje || 'No se ha podido analizar.');
    if (!propia) {
      pintarBoletin(datos);
      ponerHueco(datos.nota, `Esa es la nota de ${datos.host}: ${datos.calificacion}.`);
    }
    return datos;
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const valor = input.value.trim();
    if (!valor) { aviso.textContent = 'Escribe la dirección de una web.'; input.focus(); return; }
    enviar.disabled = true;
    enviar.textContent = 'Corrigiendo…';
    aviso.textContent = 'Leyendo sus cabeceras…';
    try {
      const datos = await analizar(valor);
      aviso.textContent = '';
      history.replaceState(null, '', `/?url=${encodeURIComponent(datos.host)}`);
      $('boletin').scrollIntoView({ behavior: reducido ? 'auto' : 'smooth', block: 'start' });
    } catch (err) {
      aviso.textContent = err.message;
    } finally {
      enviar.disabled = false;
      enviar.textContent = 'Poner nota';
    }
  });

  $('copiar').addEventListener('click', async () => {
    if (!ultimo) return;
    const texto = `${ultimo.host} saca un ${fmtNota.format(ultimo.nota)} (${ultimo.calificacion}) en seguridad web. ¿Y la tuya? ${location.origin}/?url=${encodeURIComponent(ultimo.host)}`;
    try {
      await navigator.clipboard.writeText(texto);
      $('copiar').textContent = 'Copiado';
    } catch {
      $('copiar').textContent = 'No se pudo copiar';
    }
    setTimeout(() => { $('copiar').textContent = 'Copiar mi nota'; }, 2000);
  });

  // ---------- Al cargar: un enlace compartido se analiza solo; si no, la página se pone nota a sí misma ----------
  const pedida = new URLSearchParams(location.search).get('url');
  if (pedida) {
    input.value = pedida;
    form.requestSubmit();
  } else if (location.protocol === 'https:') {
    analizar(location.origin, { propia: true })
      .then((d) => {
        ponerHueco(d.nota, `Esa es la nota de esta página, medida ahora mismo. ¿Y la tuya?`);
        if (!ultimo) pintarBoletin(d);
      })
      .catch(() => {});
  }
})();
