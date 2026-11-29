# Security Review

Data review: 2026-11-29

## Medium findings

| Severity | Confidence | File | Lines | Finding |
|---|---|---|---|---|
| MEDIUM | 9/10 | `site/index.html` | 294, 1393-1412 | POI edit secret is accepted through the query string and included in browser edit requests. It can leak through URLs, browser history, logs, referrers, or an HTTP request before HTTPS redirect. |
| MEDIUM | 8/10 | `site/index.html` | 57, 290 | Leaflet CSS and JavaScript are loaded from cdnjs without Subresource Integrity (`integrity` and `crossorigin`). |

## 1. Secret in query string

The current edit flow reads `s` from `window.location.search`, leaves it in browser-visible URL state, and sends it to the POI endpoint. The current HTTP-to-HTTPS redirect may allow an initial request containing the secret to be sent over cleartext HTTP.

The public data does not contain highly valuable secrets, and the risk is limited to unauthorized POI changes. However, the secret should not remain in the browser URL or navigation/referrer logs.

Recommended remediation:

- Prefer short-lived authenticated server sessions or HTTP Authorization instead of placing the secret in the URL.
- Add `Referrer-Policy: no-referrer`.
- Clear secret-bearing parameters after authentication or use a POST-only authentication flow.
- Keep server-side verification as mandatory authorization for every edit request.

## 2. CDN resources without Subresource Integrity

Leaflet CSS and JavaScript are loaded from cdnjs without integrity hashes.

Recommended remediation:

- Vendor Leaflet CSS and JavaScript in `site/vendor/`.
- Or add pinned `integrity="sha384-..."` and `crossorigin="anonymous"` attributes.
- Optionally add a restrictive Content Security Policy after verifying the browser and CDN requirements.
