<?php

declare(strict_types=1);

// Proxy mínimo y aislado para el RSS oficial del Servicio Sismológico Nacional.
// Evita exponer el frontend a restricciones CORS y reduce consultas con una caché breve.

const SSN_FEED_HTTPS = 'https://www.ssn.unam.mx/rss/ultimos-sismos.xml';
const SSN_FEED_HTTP = 'http://www.ssn.unam.mx/rss/ultimos-sismos.xml';
const CACHE_TTL_SECONDS = 120;
const STALE_CACHE_MAX_SECONDS = 3600;

$cacheFile = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'sas-fie-ssn-latest.xml';

header('Content-Type: application/rss+xml; charset=UTF-8');
header('Cache-Control: no-store, max-age=0');
header('X-Content-Type-Options: nosniff');

function validSsnFeed(string $content): bool
{
    $normalized = strtolower($content);

    return str_contains($normalized, '<rss')
        && str_contains($normalized, '<item')
        && strlen($content) > 200;
}

function readCache(string $cacheFile, int $maxAge): ?string
{
    if (!is_file($cacheFile)) {
        return null;
    }

    $modified = filemtime($cacheFile);
    if ($modified === false || (time() - $modified) > $maxAge) {
        return null;
    }

    $content = file_get_contents($cacheFile);

    return is_string($content) && validSsnFeed($content) ? $content : null;
}

function fetchWithCurl(string $url): ?string
{
    if (!function_exists('curl_init')) {
        return null;
    }

    $curl = curl_init($url);
    if ($curl === false) {
        return null;
    }

    curl_setopt_array($curl, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_FOLLOWLOCATION => true,
        CURLOPT_CONNECTTIMEOUT => 4,
        CURLOPT_TIMEOUT => 8,
        CURLOPT_USERAGENT => 'SAS-FIE/1.1 (SSN public RSS reader)',
        CURLOPT_HTTPHEADER => [
            'Accept: application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.5',
        ],
    ]);

    $content = curl_exec($curl);
    $status = (int) curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
    curl_close($curl);

    if (!is_string($content) || $status < 200 || $status >= 300) {
        return null;
    }

    return validSsnFeed($content) ? $content : null;
}

function fetchWithStreams(string $url): ?string
{
    if (!filter_var((string) ini_get('allow_url_fopen'), FILTER_VALIDATE_BOOLEAN)) {
        return null;
    }

    $context = stream_context_create([
        'http' => [
            'method' => 'GET',
            'timeout' => 8,
            'follow_location' => 1,
            'user_agent' => 'SAS-FIE/1.1 (SSN public RSS reader)',
            'header' => "Accept: application/rss+xml, application/xml, text/xml\r\n",
        ],
        'ssl' => [
            'verify_peer' => true,
            'verify_peer_name' => true,
        ],
    ]);

    $content = @file_get_contents($url, false, $context);

    return is_string($content) && validSsnFeed($content) ? $content : null;
}

$freshCache = readCache($cacheFile, CACHE_TTL_SECONDS);
if ($freshCache !== null) {
    echo $freshCache;
    exit;
}

$content = null;
foreach ([SSN_FEED_HTTPS, SSN_FEED_HTTP] as $url) {
    $content = fetchWithCurl($url) ?? fetchWithStreams($url);
    if ($content !== null) {
        break;
    }
}

if ($content !== null) {
    $temporaryFile = $cacheFile . '.tmp';
    if (@file_put_contents($temporaryFile, $content, LOCK_EX) !== false) {
        @rename($temporaryFile, $cacheFile);
    }

    echo $content;
    exit;
}

$staleCache = readCache($cacheFile, STALE_CACHE_MAX_SECONDS);
if ($staleCache !== null) {
    header('X-SAS-FIE-SSN-Cache: stale');
    echo $staleCache;
    exit;
}

http_response_code(502);
header('Content-Type: application/json; charset=UTF-8');
echo json_encode([
    'ok' => false,
    'message' => 'No fue posible consultar el RSS oficial del SSN.',
], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
