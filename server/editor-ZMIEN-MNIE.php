<?php
// Copy this template to the site root and rename it editor-<secret>.php.

const DATA_DIR = __DIR__ . '/data';
const GPX_NAME = 'WnB.gpx';
const MAX_GPX_BYTES = 2000000;
const MAX_BODY_BYTES = 2500000;
const MAX_POINTS = 5000;

date_default_timezone_set('Europe/Warsaw');
header('Cache-Control: no-store');
header('Referrer-Policy: strict-origin-when-cross-origin');
header('X-Robots-Tag: noindex, nofollow');
header('X-Content-Type-Options: nosniff');
header('X-Frame-Options: DENY');
header("Content-Security-Policy: frame-ancestors 'none'");

function reply(int $status, array $body): void {
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($body, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

function routeDistanceKm(array $a, array $b): float {
    $radians = M_PI / 180;
    $dLat = ($b[0] - $a[0]) * $radians;
    $dLon = ($b[1] - $a[1]) * $radians;
    $h = sin($dLat / 2) ** 2 +
        cos($a[0] * $radians) * cos($b[0] * $radians) * sin($dLon / 2) ** 2;
    return 2 * 6371 * asin(sqrt(min(1, $h)));
}

function validateRoute(string $xml): array {
    if (strlen($xml) > MAX_GPX_BYTES) return ['error' => 'Plik GPX przekracza limit 2 MB.'];
    if (stripos($xml, '<!DOCTYPE') !== false || stripos($xml, '<!ENTITY') !== false) {
        return ['error' => 'GPX nie może zawierać DOCTYPE ani ENTITY.'];
    }

    $previous = libxml_use_internal_errors(true);
    $document = new DOMDocument();
    $loaded = $document->loadXML($xml, LIBXML_NONET);
    libxml_clear_errors();
    libxml_use_internal_errors($previous);
    if (!$loaded || !$document->documentElement || $document->documentElement->localName !== 'gpx') {
        return ['error' => 'Plik nie jest poprawnym GPX.'];
    }

    $track = $document->getElementsByTagName('trk')->item(0);
    if (!$track) return ['error' => 'GPX nie zawiera śladu <trk>.'];
    $points = [];
    foreach ($track->getElementsByTagName('trkpt') as $point) {
        $latText = $point->getAttribute('lat');
        $lonText = $point->getAttribute('lon');
        if (!is_numeric($latText) || !is_numeric($lonText)) {
            return ['error' => 'GPX zawiera niepoprawne współrzędne.'];
        }
        $lat = (float) $latText;
        $lon = (float) $lonText;
        if (!is_finite($lat) || !is_finite($lon) || abs($lat) > 90 || abs($lon) > 180) {
            return ['error' => 'GPX zawiera niepoprawne współrzędne.'];
        }
        $last = end($points);
        if ($last === false || $last[0] !== $lat || $last[1] !== $lon) {
            $points[] = [$lat, $lon];
            if (count($points) > MAX_POINTS) {
                return ['error' => 'GPX przekracza limit 5000 różnych punktów.'];
            }
        }
    }
    if (count($points) < 2) return ['error' => 'Trasa musi zawierać co najmniej 2 różne punkty.'];

    $distance = 0.0;
    for ($i = 1; $i < count($points); $i++) {
        $distance += routeDistanceKm($points[$i - 1], $points[$i]);
    }
    $name = $track->getElementsByTagName('name')->item(0);
    return [
        'error' => null,
        'title' => $name ? trim($name->textContent) : '',
        'points' => count($points),
        'distanceKm' => $distance
    ];
}

function withRouteLock(callable $callback) {
    if (!is_dir(DATA_DIR) && !mkdir(DATA_DIR, 0755, true) && !is_dir(DATA_DIR)) {
        throw new RuntimeException('Nie można utworzyć katalogu data.');
    }
    $lock = fopen(DATA_DIR . '/' . GPX_NAME . '.lock', 'c');
    if (!$lock) throw new RuntimeException('Nie można zablokować pliku trasy.');
    if (!flock($lock, LOCK_EX)) {
        fclose($lock);
        throw new RuntimeException('Nie można zablokować pliku trasy.');
    }
    try {
        return $callback();
    } finally {
        flock($lock, LOCK_UN);
        fclose($lock);
    }
}

function saveRoute(string $xml): void {
    withRouteLock(function () use ($xml): void {
        $target = DATA_DIR . '/' . GPX_NAME;
        $temporary = $target . '.' . bin2hex(random_bytes(8)) . '.tmp';
        $written = file_put_contents($temporary, $xml, LOCK_EX);
        if ($written !== strlen($xml)) {
            @unlink($temporary);
            throw new RuntimeException('Nie można zapisać pliku tymczasowego GPX.');
        }
        if (is_file($target) && !copy($target, $target . '.prev')) {
            @unlink($temporary);
            throw new RuntimeException('Nie można zachować poprzedniej trasy.');
        }
        if (!rename($temporary, $target)) {
            @unlink($temporary);
            throw new RuntimeException('Nie można podmienić pliku GPX.');
        }
    });
}

function deleteRoute(): bool {
    return withRouteLock(function (): bool {
        $target = DATA_DIR . '/' . GPX_NAME;
        if (!is_file($target)) return false;
        $previous = $target . '.' . bin2hex(random_bytes(8)) . '.tmp';
        if (!copy($target, $previous)) throw new RuntimeException('Nie można zachować poprzedniej trasy.');
        if (!rename($previous, $target . '.prev')) {
            @unlink($previous);
            throw new RuntimeException('Nie można zachować poprzedniej trasy.');
        }
        if (!unlink($target)) throw new RuntimeException('Nie można usunąć bieżącej trasy.');
        return true;
    });
}

$scriptName = basename((string) ($_SERVER['SCRIPT_NAME'] ?? ''));
if (!preg_match('/\Aeditor-([A-Za-z0-9_-]{24,128})\.php\z/', $scriptName, $matches)) {
    http_response_code(404);
    exit;
}
$expectedSecret = $matches[1];

if (($_SERVER['REQUEST_METHOD'] ?? '') === 'POST') {
    $length = (int) ($_SERVER['CONTENT_LENGTH'] ?? 0);
    if ($length > MAX_BODY_BYTES) reply(413, ['error' => 'Żądanie jest za duże.']);
    $raw = file_get_contents('php://input');
    if ($raw === false) reply(400, ['error' => 'Nie można odczytać żądania.']);
    if (strlen($raw) > MAX_BODY_BYTES) reply(413, ['error' => 'Żądanie jest za duże.']);
    try {
        $body = json_decode($raw, true, 512, JSON_THROW_ON_ERROR);
    } catch (JsonException $error) {
        reply(400, ['error' => 'Niepoprawny JSON.']);
    }
    if (!is_array($body)) reply(400, ['error' => 'Niepoprawny JSON.']);
    $secret = isset($body['secret']) && is_string($body['secret']) ? $body['secret'] : '';
    if (!hash_equals($expectedSecret, $secret)) reply(401, ['error' => 'Nieprawidłowy sekret.']);

    $action = $body['action'] ?? '';
    if ($action === 'verify') reply(200, ['ok' => true]);
    if ($action === 'delete') {
        try {
            $deleted = deleteRoute();
            reply(200, ['ok' => true, 'deleted' => $deleted]);
        } catch (Throwable $error) {
            error_log('Route editor delete failed: ' . $error->getMessage());
            reply(500, ['error' => 'Nie udało się usunąć trasy.']);
        }
    }
    if ($action !== 'save') reply(400, ['error' => 'Nieznana operacja.']);
    if (!isset($body['gpx']) || !is_string($body['gpx'])) {
        reply(422, ['error' => 'Brak treści GPX.']);
    }

    $route = validateRoute($body['gpx']);
    if ($route['error'] !== null) reply(422, ['error' => $route['error']]);
    try {
        saveRoute($body['gpx']);
        reply(200, [
            'ok' => true,
            'title' => $route['title'],
            'points' => $route['points'],
            'distanceKm' => $route['distanceKm']
        ]);
    } catch (Throwable $error) {
        error_log('Route editor save failed: ' . $error->getMessage());
        reply(500, ['error' => 'Nie udało się zapisać trasy.']);
    }
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'GET') {
    header('Allow: GET, POST');
    http_response_code(405);
    exit;
}
header('Content-Type: text/html; charset=utf-8');
$editorConfig = json_encode(
    ['secret' => $expectedSecret, 'endpoint' => $scriptName],
    JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT
);
?>
<!doctype html>
<html lang="pl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="strict-origin-when-cross-origin">
<meta name="theme-color" content="#14213d">
<title>Edytor trasy — Wtorek na Bulwarach</title>
<link rel="icon" href="WnB_logo.svg" type="image/svg+xml">
<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.css">
<link rel="stylesheet" href="map-theme.css">
<link rel="stylesheet" href="editor.css">
<script src="config.js"></script>
</head>
<body>
<header class="editorHeader">
  <img class="editorLogo" src="WnB_logo.svg" alt="" aria-hidden="true">
  <div class="editorTitleGroup">
    <label class="srOnly" id="routeTitleLabel" for="routeTitle"></label>
    <input id="routeTitle" type="text" maxlength="120" autocomplete="off">
    <span id="routeDistance"></span>
  </div>
  <button class="editorIconButton menuToggle" id="menuToggle" type="button" aria-expanded="false" aria-controls="editorMenu">
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>
  </button>
</header>
<main class="editorStage">
  <div id="map" aria-label="Mapa edycji trasy"></div>
  <div id="editorStatus" class="editorStatus" role="status" aria-live="polite" hidden></div>
  <div class="editorTools" id="editorTools" aria-label="Narzędzia mapy">
    <button class="editorFab" id="downloadRoute" type="button" hidden>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12m0 0 5-5m-5 5-5-5M4 20h16"/></svg>
    </button>
    <button class="editorFab" id="uploadRoute" type="button">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V4m0 0L7 9m5-5 5 5M4 20h16"/></svg>
    </button>
    <button class="editorFab editorFabPrimary" id="saveRoute" type="button">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h12l3 3v13H4V4z"/><path d="M8 4v6h8V4M8 20v-6h8v6"/></svg>
    </button>
    <button class="editorFab" id="clearRoute" type="button">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6m4-6v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>
    </button>
    <span class="editorToolGap" aria-hidden="true"></span>
    <button class="editorFab" id="zoomIn" type="button">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
    </button>
    <button class="editorFab" id="zoomOut" type="button">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14"/></svg>
    </button>
    <button class="editorFab" id="fitRoute" type="button" hidden>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/></svg>
    </button>
  </div>
  <input id="gpxFile" type="file" accept=".gpx,application/gpx+xml,application/xml,text/xml" hidden>
  <div class="editorMenu" id="editorMenu" hidden>
    <div class="editorMenuHeader">
      <strong id="menuHeading"></strong>
      <button class="editorIconButton menuClose" id="menuClose" type="button" aria-label="Close menu">×</button>
    </div>
    <a class="editorMenuLink" href="./" id="publicMapLink"></a>
    <div class="editorMenuLanguage">
      <span id="languageHeading"></span>
      <button type="button" data-lang="pl">Polski</button>
      <button type="button" data-lang="en">English</button>
    </div>
  </div>
</main>
<script src="https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.js"></script>
<script src="route-core.js"></script>
<script src="map-icons.js"></script>
<script src="poi-popup.js"></script>
<script>window.WNB_EDITOR = <?php echo $editorConfig; ?>;</script>
<script src="editor.js"></script>
</body>
</html>
