# Seguridad

Aprueba tu web descarga direcciones que escribe cualquiera, así que un fallo en el propio analizador (SSRF, saltarse el límite de peticiones, inyección en la interfaz…) importa de verdad.

## Cómo avisar

No abras un issue público. Usa **[Report a vulnerability](https://github.com/rlssj/aprueba-tu-web/security/advisories/new)** en la pestaña *Security* del repositorio: el aviso queda privado hasta que esté arreglado.

Cuenta qué has hecho, qué esperabas y qué pasó, con la URL o la petición exacta si puedes. Intentaré responder en unos días.

## Qué entra

- El Worker (`src/`) y la API `/api/analizar`.
- La web pública (`public/`).

No entra la nota que saca una web de terceros: eso es el resultado del análisis, no un fallo del analizador.
