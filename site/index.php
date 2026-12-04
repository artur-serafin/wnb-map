<?php
declare(strict_types=1);

const DEFAULT_PAGE_TITLE = 'Wtorek na Bulwarach — przejazdy rolkowe';
const HISTORY_PAGE_TITLE = 'Historia tras — Wtorek na Bulwarach';
const MAX_GPX_BYTES = 2000000;
const CANONICAL_BASE_URL = 'https://wtoreknabulwarach.pl/';

function escapeHtml(string $value): string
{
    return htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

function logMetadataIssue(string $message): void
{
    error_log('index.php: ' . $message);
}

function plannedRouteTitle(): ?string
{
    $path = __DIR__ . '/data/WnB.gpx';
    if (!is_file($path)) {
        return null;
    }

    $size = filesize($path);
    if ($size === false || $size > MAX_GPX_BYTES) {
        logMetadataIssue('The planned GPX file is unreadable or exceeds the size limit.');
        return null;
    }

    $xml = file_get_contents($path);
    if ($xml === false) {
        logMetadataIssue('Could not read the planned GPX file.');
        return null;
    }
    if (stripos($xml, '<!DOCTYPE') !== false || stripos($xml, '<!ENTITY') !== false) {
        logMetadataIssue('The planned GPX file contains a forbidden DOCTYPE or ENTITY.');
        return null;
    }

    $previousErrorMode = libxml_use_internal_errors(true);
    $document = new DOMDocument();
    try {
        $loaded = $document->loadXML($xml, LIBXML_NONET);
    } finally {
        libxml_clear_errors();
        libxml_use_internal_errors($previousErrorMode);
    }

    if (!$loaded || !$document->documentElement || $document->documentElement->localName !== 'gpx') {
        logMetadataIssue('The planned GPX file is not valid GPX XML.');
        return null;
    }

    $track = $document->getElementsByTagName('trk')->item(0);
    $name = $track ? $track->getElementsByTagName('name')->item(0) : null;
    $title = $name ? trim($name->textContent) : '';
    return $title !== '' ? $title : null;
}

function historicalRouteTitle(string $file): ?string
{
    $path = __DIR__ . '/gpx-history/routes.json';
    if (!is_file($path)) {
        return null;
    }

    $json = file_get_contents($path);
    if ($json === false) {
        logMetadataIssue('Could not read the historical routes index.');
        return null;
    }

    try {
        $routes = json_decode($json, true, 512, JSON_THROW_ON_ERROR);
    } catch (JsonException $error) {
        logMetadataIssue('The historical routes index is invalid JSON.');
        return null;
    }

    if (!is_array($routes)) {
        logMetadataIssue('The historical routes index is not a JSON list.');
        return null;
    }

    foreach ($routes as $route) {
        if (is_array($route) && ($route['file'] ?? null) === $file &&
            isset($route['title']) && is_string($route['title']) && trim($route['title']) !== '') {
            return trim($route['title']);
        }
    }
    return null;
}

function replaceMarkedAttribute(string $html, string $tagName, string $marker, string $attribute, string $value): string
{
    $marker = preg_quote($marker, '~');
    $tagPattern = '~<' . preg_quote($tagName, '~') .
        '\b(?=[^>]*\bdata-wnb-meta="' . $marker . '")[^>]*>~i';
    $tagCount = 0;
    $html = preg_replace_callback($tagPattern, static function (array $matches) use ($attribute, $value): string {
        $attributePattern = '~\b' . preg_quote($attribute, '~') . '="[^"]*"~i';
        $attributeCount = 0;
        $tag = preg_replace_callback($attributePattern, static function () use ($attribute, $value): string {
            return $attribute . '="' . escapeHtml($value) . '"';
        }, $matches[0], 1, $attributeCount);
        if ($attributeCount !== 1 || $tag === null) {
            throw new RuntimeException('Could not replace the ' . $attribute . ' metadata attribute.');
        }
        return $tag;
    }, $html, 1, $tagCount);

    if ($tagCount !== 1 || $html === null) {
        throw new RuntimeException('Could not find the ' . $marker . ' metadata tag.');
    }
    return $html;
}

function replaceMarkedTitle(string $html, string $title): string
{
    $pattern = '~<title\b(?=[^>]*\bdata-wnb-meta="title")[^>]*>.*?</title>~is';
    $count = 0;
    $html = preg_replace_callback($pattern, static function (array $matches) use ($title): string {
        if (!preg_match('~\A(<title\b[^>]*>).*?(</title>)\z~is', $matches[0], $parts)) {
            throw new RuntimeException('Could not parse the title metadata tag.');
        }
        return $parts[1] . escapeHtml($title) . $parts[2];
    }, $html, 1, $count);

    if ($count !== 1 || $html === null) {
        throw new RuntimeException('Could not find the title metadata tag.');
    }
    return $html;
}

$history = $_GET['history'] ?? null;
$historyRouteFile = is_string($history) && preg_match('/\A[A-Za-z0-9][A-Za-z0-9._-]*\.gpx\z/', $history)
    ? $history
    : null;
$pageTitle = DEFAULT_PAGE_TITLE;
$canonicalUrl = CANONICAL_BASE_URL;

if ($history === 'list') {
    $pageTitle = HISTORY_PAGE_TITLE;
    $canonicalUrl .= '?history=list';
} elseif ($historyRouteFile !== null) {
    $pageTitle = historicalRouteTitle($historyRouteFile) ?? HISTORY_PAGE_TITLE;
    $canonicalUrl .= '?history=' . rawurlencode($historyRouteFile);
} elseif (!array_key_exists('history', $_GET)) {
    $pageTitle = plannedRouteTitle() ?? DEFAULT_PAGE_TITLE;
}

$template = file_get_contents(__DIR__ . '/index.html');
if ($template === false) {
    throw new RuntimeException('Could not read the HTML page template.');
}

$template = replaceMarkedTitle($template, $pageTitle);
$template = replaceMarkedAttribute($template, 'meta', 'og-title', 'content', $pageTitle);
$template = replaceMarkedAttribute($template, 'meta', 'twitter-title', 'content', $pageTitle);
$template = replaceMarkedAttribute($template, 'meta', 'og-url', 'content', $canonicalUrl);
$template = replaceMarkedAttribute($template, 'link', 'canonical', 'href', $canonicalUrl);

header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-cache, must-revalidate');
echo $template;
