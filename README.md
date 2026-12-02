<p align="center">
  <a href="https://aprueba-tu-web.raulgil-dev.workers.dev"><img src="docs/banner.png" alt="Aprueba tu web: la nota de seguridad de cualquier web en cinco segundos" width="100%"></a>
</p>

<p align="center">
  <a href="https://github.com/rlssj/aprueba-tu-web/actions/workflows/tests.yml"><img src="https://img.shields.io/github/actions/workflow/status/rlssj/aprueba-tu-web/tests.yml?branch=main&style=flat-square&label=tests" alt="tests"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/rlssj/aprueba-tu-web?style=flat-square" alt="Licencia MIT"></a>
  <img src="https://img.shields.io/badge/Cloudflare-Workers-F38020?style=flat-square&logo=cloudflare&logoColor=white" alt="Cloudflare Workers">
  <img src="https://img.shields.io/badge/dependencias-0-2456d6?style=flat-square" alt="0 dependencias en producción">
</p>

<p align="center">
  <a href="https://aprueba-tu-web.raulgil-dev.workers.dev"><b>Ponle nota a tu web</b></a> ·
  <a href="#qué-mira">Qué mira</a> ·
  <a href="#el-ibex-35-saca-un-63">El IBEX 35</a> ·
  <a href="README.en.md">English</a>
</p>

# Aprueba tu web

Pon nota a la seguridad de cualquier web en cinco segundos. Escribes la dirección y te devuelve un boletín de notas sobre 10, de Insuficiente a Sobresaliente, con la línea exacta que falta para aprobar cada asignatura. Sin registro, sin cookies y sin guardar tu IP.

<p align="center">
  <img src="docs/demo.gif" alt="Demo: se escribe example.com, saca un 2,5 y se abre cómo arreglar la Content-Security-Policy" width="100%">
</p>

## Qué mira

Pide la portada una sola vez, como un navegador, y puntúa sus cabeceras HTTP:

| Asignatura | Puntos | Qué comprueba |
| --- | --- | --- |
| HTTPS | 1,5 | Que se sirva cifrada y que la versión http redirija a https |
| HSTS | 1,5 | `Strict-Transport-Security` con al menos 180 días |
| Content-Security-Policy | 2 | Que exista y no permita `unsafe-inline`, `unsafe-eval` ni comodines en los scripts |
| Clickjacking | 1 | `X-Frame-Options` o `frame-ancestors` |
| X-Content-Type-Options | 1 | `nosniff` |
| Referrer-Policy | 1 | Que no filtre la URL completa a otras webs |
| Permissions-Policy | 0,5 | Que limite cámara, micrófono, ubicación… |
| Cookies | 1 | `Secure`, `HttpOnly` y `SameSite` en cada cookie |
| Versiones a la vista | 0,5 | Que no enseñe `X-Powered-By` ni la versión del servidor |

Es un primer filtro de configuración, no una auditoría: una web con un 10 puede tener otros fallos.

## El IBEX 35 saca un 6,3

El 25 de noviembre de 2026 pasé el examen a las portadas de las empresas del IBEX 35 ([lista](datos/ibex35.txt), [resumen](datos/ibex35-resumen.json)). Respondieron 34:

- Nota media: **6,3**
- **33 de 34** no tienen una CSP que bloquee scripts inyectados
- **30 de 34** no limitan qué APIs del navegador se pueden usar
- **8** suspenden y solo **2** sacan sobresaliente; ninguna llega al 10

Lo puedes repetir con `npm run escanear -- datos/ibex35.txt`.

## Cómo está hecho

- **Cloudflare Workers**, sin dependencias en producción: un solo Worker sirve la web estática y la API `/api/analizar`.
- **HTML, CSS y JavaScript a mano**, sin framework. Fuentes autoalojadas para que la propia página no cargue nada de terceros y pueda sacar un 10 con una CSP `default-src 'self'`.
- **Tests con `node:test`** y un `fetch` falso, en GitHub Actions.

### Seguridad del propio analizador

Una herramienta que descarga URLs que escribe el usuario es un blanco fácil para SSRF, así que:

- Solo acepta `http` y `https`, puertos web habituales y nada de usuario y contraseña en la URL.
- Antes de cada petición resuelve el dominio por DNS sobre HTTPS y lo rechaza si alguna IP es privada, de loopback, link-local (`169.254.169.254`) o reservada, en IPv4 e IPv6.
- No sigue redirecciones a ciegas: valida cada salto de nuevo (máximo 5).
- No lee el cuerpo de la respuesta, solo las cabeceras, con un tiempo máximo de 8 segundos.
- Limita a 10 análisis por minuto y visitante con el rate limiter de Workers, y guarda cada resultado 10 minutos en caché para no saturar la web analizada.
- No guarda IPs ni usa cookies. Los logs solo registran el dominio y la nota.
- En la interfaz nunca se usa `innerHTML` con datos externos.

## Ejecutarlo en local

```bash
npm install
npm test          # tests del analizador
npm run dev       # http://localhost:8787
npm run deploy    # publica en tu cuenta de Cloudflare
```

## Qué aprendí

- Que un Worker no se puede pedir a sí mismo por la red: para que la web se pusiera nota tuve que resolver esas peticiones dentro del propio Worker.
- Que algunos DNS geolocalizados no responden igual a todos los resolutores, así que el analizador pregunta a un segundo resolutor antes de dar un dominio por inexistente.
- Que muchas webs grandes protegen la portada con un WAF que responde distinto a un bot que a un navegador, y que eso también cambia sus cabeceras.

## Qué mejoraría

- Comprobar la versión de TLS y la cadena de certificados.
- Analizar también la CSP de las páginas internas, no solo la de la portada.
- Un histórico para ver cómo evoluciona la nota de una web con el tiempo.

## Créditos

Foto del boletín de 1911: "Tomasz Piskorski school report card in 1911", de Happa, [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/), vía [Wikimedia Commons](https://commons.wikimedia.org/w/index.php?curid=46949198).

Licencia MIT. Si encuentras un fallo de seguridad en el propio analizador, mira [SECURITY.md](SECURITY.md); para todo lo demás, [CONTRIBUTING.md](CONTRIBUTING.md).

Si te ha servido para subir la nota de tu web, una ⭐ ayuda a que lo encuentre más gente.
