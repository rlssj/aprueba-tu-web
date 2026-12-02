# Cómo colaborar

Gracias por echar una mano. Lo más útil ahora mismo:

- **Webs que salen con una nota rara.** Abre un issue con la dirección, la nota que da y la que esperabas.
- **Nuevas comprobaciones**, por ejemplo la versión de TLS o la CSP de páginas internas (ver "Qué mejoraría" en el README).
- **Textos.** Si una explicación o un "Cómo arreglarlo" no se entiende, cuéntalo.

## En local

```bash
npm install
npm test          # tienen que pasar todos
npm run dev       # http://localhost:8787
```

## Pull requests

- Uno por cambio, con un test en `tests/` si tocas el analizador.
- Sin dependencias nuevas en producción: el Worker no lleva ninguna y así se queda.
- En la interfaz nada de `innerHTML` con datos externos.
- Los textos de la web van en castellano.
