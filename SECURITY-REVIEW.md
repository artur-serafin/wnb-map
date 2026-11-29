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

## 3. Abuse and load limits

The application has no application-level rate limiting, WAF policy, PHP concurrency limit,
or storage quota documented in the repository. Hosting-level limits are therefore the main
unknown.

The most important distinction is which PHP endpoint actually participates in normal traffic:

| Endpoint | Normal exposure | 1000-user abuse impact |
|---|---|---|
| `ingest-<secret>.php` | Active: Traccar sends new position updates | The secreted filename is effectively public to authorized writer devices. No per-device or per-IP limit exists, and accepted writes serialize through `flock` and disk replacement. |
| `update-<secret>.php` | Only POI edit mode | Usually unavailable to visitors; a 1000-user attack would require the secret, a leaked endpoint name, or abuse by an administrator/browser session. |
| `upload-<secret>.php` | Only upload/archive administration | Usually unavailable to visitors. The endpoint allows 2 MB GPX and 200 KB POI bodies, deletes, uploads, and route archiving. |
| `generate-routes-<secret>.php` | Only one-time/history index administration | Usually unavailable to visitors. Repeated secret-bearing calls can rescan and rewrite history if the script remains deployed. |

### Public reader traffic

Normal 1000-reader traffic does not execute PHP for `latest.json`, GPX, POI JSON, or static
page resources. The browser polls `latest.json` every 8 seconds, so 1000 readers can generate
roughly 125 origin reads per second. That file is explicitly no-cache/no-store through the client
and server configuration, and `latest.json?t=<timestamp>` bypasses normal cache keys.

This is a relevant availability concern even if PHP admin endpoints are never used:

- the host still receives up to 125 static JSON requests per second,
- Apache must serve every request rather than a CDN/edge,
- the end result depends on the OVH Personal tier, worker limits, network, and unrelated traffic.

The 200-reader test in `tools/load.js` does not establish headroom for 1000 readers.

### Public writer traffic

The ingest endpoint is the main abuse target:

- a valid-looking request needs only the secret-bearing filename plus coordinates and a timestamp,
- coordinates and timestamps are validated, but the endpoint has no writer identity,
- any accepted timestamp newer than the stored one replaces `last`,
- timestamps up to 300 seconds in the future are accepted,
- each accepted write obtains an exclusive lock and rewrites `latest.json`,
- 1000 writers can therefore create lock, PHP-worker, and disk-I/O contention,
- the 80-point tail and 4 KB body limit bound stored size, but not request count or lock contention.

A 1000-user `latest.json` load test is primarily a static read problem. A 1000-writer ingest load
test is a disk mutation problem and is not reasonably contained by the current application
alone.

### Administrative PHP traffic

Without the secret, visitors cannot normally invoke meaningful POI, route, archive, or upload
actions. This limits real risk if:

- the secret endpoint filenames are not published,
- `update`, `upload`, and `generate-routes` names are not exposed in source/control files,
- the actual secrets are not committed or included in logs/referrers,
- the upload and generate scripts are removed or disabled after use.

The risk becomes meaningful if:

- a secret is shared or guessed,
- an endpoint name is exposed in an access log, browser URL, support message, or backup,
- an attacker sends repeated authorized operations,
- there is no CSRF/session control on the browser administration flow.

### Conclusions

- The public admin PHP endpoints are low-risk for random unauthenticated Internet visitors
  because the authorization is external to the public page and is a secret filename plus secret
  field where applicable.
- The ingest endpoint is public-purpose infrastructure and is the primary PHP abuse surface.
- Static reader traffic is also a concern, but it does not execute PHP and can be mitigated more
  easily with CDN or edge caching.
- `upload`, `update`, and `generate-routes` should be treated as privileged operations and
  deployed only with the current secret, strong network/host protections, and preferably removed
  after administration is complete.
