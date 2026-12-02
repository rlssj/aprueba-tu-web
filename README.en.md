<p align="center">
  <a href="https://aprueba-tu-web.raulgil-dev.workers.dev"><img src="docs/banner.png" alt="Aprueba tu web: a security grade for any website in five seconds" width="100%"></a>
</p>

<p align="center">
  <a href="https://aprueba-tu-web.raulgil-dev.workers.dev"><b>Grade your site</b></a> ·
  <a href="README.md">Español</a>
</p>

# Aprueba tu web

"Aprueba tu web" is Spanish for "get your website a passing grade". Type any URL and in about five seconds you get a school report card out of 10 for its HTTP security headers, with the exact line you need to add to fix each one. No sign-up, no cookies, no stored IPs.

<p align="center">
  <img src="docs/demo.gif" alt="Demo: example.com gets a 2.5 and the Content-Security-Policy fix is shown" width="100%">
</p>

The interface is in Spanish, but the fixes are plain header lines you can copy as they are.

## What it checks

| Subject | Points | What it looks for |
| --- | --- | --- |
| HTTPS | 1.5 | Served over HTTPS, and http redirects to https |
| HSTS | 1.5 | `Strict-Transport-Security` for at least 180 days |
| Content-Security-Policy | 2 | Present, with no `unsafe-inline`, `unsafe-eval` or wildcards for scripts |
| Clickjacking | 1 | `X-Frame-Options` or `frame-ancestors` |
| X-Content-Type-Options | 1 | `nosniff` |
| Referrer-Policy | 1 | Doesn't leak the full URL to other sites |
| Permissions-Policy | 0.5 | Restricts camera, microphone, location… |
| Cookies | 1 | `Secure`, `HttpOnly` and `SameSite` on every cookie |
| Exposed versions | 0.5 | No `X-Powered-By` and no server version |

It's a first pass on configuration, not an audit: a site that gets a 10 can still have other bugs.

## Spain's IBEX 35 gets a 6.3

On 25 November 2026 I graded the home pages of the 35 companies in Spain's main stock index. 34 responded. The average was **6.3**, 33 of the 34 have no CSP that blocks injected scripts, and none of them gets a 10. You can re-run it with `npm run escanear -- datos/ibex35.txt`.

## How it's built

- A single **Cloudflare Worker** with no production dependencies serves the static site and the `/api/analizar` endpoint.
- Hand-written HTML, CSS and JavaScript. Fonts are self-hosted, so the page scores a 10 itself with `default-src 'self'`.
- SSRF-hardened: only http and https on standard ports, DNS-over-HTTPS resolution that rejects private, loopback, link-local and reserved IPs (v4 and v6), each redirect hop is re-validated (5 at most), headers only (the body is never read), an 8-second timeout, a rate limit of 10 per minute and a 10-minute cache.
- Tests with `node:test` and a fake `fetch`, run in GitHub Actions.

```bash
npm install
npm test
npm run dev       # http://localhost:8787
```

MIT licensed. If you find a security bug in the analyzer itself, see [SECURITY.md](SECURITY.md).
