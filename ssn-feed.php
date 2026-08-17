<?php

declare(strict_types=1);

// Proxy aislado para el RSS oficial del Servicio Sismológico Nacional.
// Además de retransmitir el RSS, conserva el último evento sísmico relevante
// para Manzanillo/Colima, de modo que no desaparezca cuando salga de la ventana
// de "últimos sismos" del SSN.

const SSN_FEED_HTTPS = 'https://www.ssn.unam.mx/rss/ultimos-sismos.xml';
const SSN_FEED_HTTP = 'http://www.ssn.unam.mx/rss/ultimos-sismos.xml';

const CACHE_TTL_SECONDS = 120;
const STALE_CACHE_MAX_SECONDS = 3600;

const SSN_REFERENCE_LATITUDE = 19.052;
const SSN_REFERENCE_LONGITUDE = -104.316;
const SSN_MAX_DISTANCE_KM = 250.0;

// Criterio operativo de relevancia para Manzanillo:
// - muy cercano (<= 30 km): M >= 3.0
// - cercano (<= 100 km): M >= 3.5
// - regional (<= 250 km): M >= 4.0
const SSN_NEAR_DISTANCE_KM = 30.0;
const SSN_NEAR_MIN_MAGNITUDE = 3.0;
const SSN_MID_DISTANCE_KM = 100.0;
const SSN_MID_MIN_MAGNITUDE = 3.5;
const SSN_FAR_MIN_MAGNITUDE = 4.0;

// Punto de partida verificado del monitoreo local:
// SSN, 13/08/2026 01:39:40, M3.3, 8 km al SO de Manzanillo, Col.
// Este valor NO queda fijo en pantalla: se reemplaza automáticamente cuando
// se detecta un evento posterior que cumpla el criterio local por distancia.
const SSN_BASELINE_EVENT = [
    'magnitude' => 3.3,
    'date' => '2026-08-13',
    'time' => '01:39:40',
    'location' => '8 km al SUROESTE de MANZANILLO, COL',
    'latitude' => 18.996,
    'longitude' => -104.359,
];

$feedCacheFile = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'sas-fie-ssn-latest.xml';

$persistentDirectory = (is_dir('/var/tmp') && is_writable('/var/tmp'))
    ? '/var/tmp'
    : sys_get_temp_dir();

$lastRelevantFile = $persistentDirectory
    . DIRECTORY_SEPARATOR
    . 'sas-fie-ssn-last-relevant.json';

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

function readFeedCache(string $cacheFile, int $maxAge): ?string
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
        CURLOPT_USERAGENT => 'SAS-FIE/1.2 (SSN public RSS reader)',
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
            'user_agent' => 'SAS-FIE/1.2 (SSN public RSS reader)',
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

function decodeXmlValue(string $value): string
{
    $value = preg_replace('/^\s*<!\[CDATA\[(.*)\]\]>\s*$/si', '$1', $value) ?? $value;
    $value = strip_tags($value);
    $value = html_entity_decode($value, ENT_QUOTES | ENT_XML1, 'UTF-8');

    return trim(preg_replace('/\s+/u', ' ', $value) ?? $value);
}

function extractXmlTag(string $itemXml, array $tagNames): ?string
{
    foreach ($tagNames as $tagName) {
        $quoted = preg_quote($tagName, '/');
        if (preg_match('/<' . $quoted . '\b[^>]*>(.*?)<\/' . $quoted . '>/si', $itemXml, $match)) {
            $value = decodeXmlValue($match[1]);
            if ($value !== '') {
                return $value;
            }
        }
    }

    return null;
}

function parseNumber(?string $value): ?float
{
    if ($value === null) {
        return null;
    }

    $normalized = str_replace(',', '.', trim($value));

    return is_numeric($normalized) ? (float) $normalized : null;
}

function calculateDistanceKm(float $latitude, float $longitude): float
{
    $earthRadiusKm = 6371.0;

    $lat1 = deg2rad(SSN_REFERENCE_LATITUDE);
    $lat2 = deg2rad($latitude);
    $latDelta = deg2rad($latitude - SSN_REFERENCE_LATITUDE);
    $lonDelta = deg2rad($longitude - SSN_REFERENCE_LONGITUDE);

    $haversine =
        sin($latDelta / 2) ** 2
        + cos($lat1) * cos($lat2) * sin($lonDelta / 2) ** 2;

    $centralAngle = 2 * atan2(
        sqrt($haversine),
        sqrt(max(0.0, 1.0 - $haversine))
    );

    return $earthRadiusKm * $centralAngle;
}

function parseEventFromItem(string $itemXml): ?array
{
    $title = extractXmlTag($itemXml, ['title']) ?? '';
    $description = extractXmlTag($itemXml, ['description']) ?? '';
    $combined = trim($title . ' ' . $description);

    if (!preg_match('/^\s*(\d+(?:[.,]\d+)?)\s*,/u', $title, $magnitudeMatch)
        && !preg_match('/magnitud\s*(?::|de)?\s*(\d+(?:[.,]\d+)?)/iu', $combined, $magnitudeMatch)) {
        return null;
    }

    $magnitude = parseNumber($magnitudeMatch[1]);
    if ($magnitude === null) {
        return null;
    }

    if (!preg_match('/(\d{4}-\d{2}-\d{2})[T,\s]+(\d{1,2}:\d{2}:\d{2})/u', $combined, $dateMatch)
        && !preg_match('/(\d{1,2})[\/-](\d{1,2})[\/-](\d{2,4})[^\d]+(\d{1,2}:\d{2}:\d{2})/u', $combined, $shortDateMatch)) {
        return null;
    }

    if (isset($dateMatch[1])) {
        $date = $dateMatch[1];
        $time = str_pad($dateMatch[2], 8, '0', STR_PAD_LEFT);
    } else {
        $year = strlen($shortDateMatch[3]) === 2
            ? '20' . $shortDateMatch[3]
            : $shortDateMatch[3];
        $date = sprintf(
            '%04d-%02d-%02d',
            (int) $year,
            (int) $shortDateMatch[2],
            (int) $shortDateMatch[1]
        );
        $time = str_pad($shortDateMatch[4], 8, '0', STR_PAD_LEFT);
    }

    $latitude = parseNumber(
        extractXmlTag($itemXml, ['geo:lat', 'lat', 'latitude', 'latitud'])
    );
    $longitude = parseNumber(
        extractXmlTag($itemXml, ['geo:long', 'geo:lon', 'long', 'lon', 'lng', 'longitude', 'longitud'])
    );

    if ($latitude === null && preg_match('/latitud\s*:?\s*(-?\d+(?:[.,]\d+)?)/iu', $combined, $latMatch)) {
        $latitude = parseNumber($latMatch[1]);
    }

    if ($longitude === null && preg_match('/longitud\s*:?\s*(-?\d+(?:[.,]\d+)?)/iu', $combined, $lonMatch)) {
        $longitude = parseNumber($lonMatch[1]);
    }

    if ($latitude === null || $longitude === null) {
        return null;
    }

    $location = preg_replace('/^\s*\d+(?:[.,]\d+)?\s*,\s*/u', '', $title) ?? $title;
    $location = trim($location);

    // Si el título incluye también fecha/hora, se limpia para dejar solo el epicentro.
    $location = preg_replace(
        '/^\d{4}-\d{2}-\d{2}\s+\d{1,2}:\d{2}:\d{2}\s*,\s*/u',
        '',
        $location
    ) ?? $location;

    $location = preg_replace(
        '/:\s*-?\d+(?:[.,]\d+)?°?\s*,.*$/u',
        '',
        $location
    ) ?? $location;

    $distanceKm = calculateDistanceKm($latitude, $longitude);

    return [
        'magnitude' => $magnitude,
        'date' => $date,
        'time' => $time,
        'location' => trim($location),
        'latitude' => $latitude,
        'longitude' => $longitude,
        'distanceKm' => $distanceKm,
    ];
}

function eventTimestamp(array $event): int
{
    $timestamp = strtotime(($event['date'] ?? '') . ' ' . ($event['time'] ?? ''));

    return $timestamp === false ? 0 : $timestamp;
}

function isRelevantEvent(array $event): bool
{
    if (!isset($event['magnitude'], $event['distanceKm'])) {
        return false;
    }

    $magnitude = (float) $event['magnitude'];
    $distanceKm = (float) $event['distanceKm'];

    if ($distanceKm > SSN_MAX_DISTANCE_KM) {
        return false;
    }

    if ($distanceKm <= SSN_NEAR_DISTANCE_KM) {
        return $magnitude >= SSN_NEAR_MIN_MAGNITUDE;
    }

    if ($distanceKm <= SSN_MID_DISTANCE_KM) {
        return $magnitude >= SSN_MID_MIN_MAGNITUDE;
    }

    return $magnitude >= SSN_FAR_MIN_MAGNITUDE;
}

function findLatestRelevantEvent(string $feed): ?array
{
    if (!preg_match_all('/<item\b[^>]*>.*?<\/item>/si', $feed, $matches)) {
        return null;
    }

    $latest = null;

    foreach ($matches[0] as $itemXml) {
        $event = parseEventFromItem($itemXml);

        if ($event === null || !isRelevantEvent($event)) {
            continue;
        }

        if ($latest === null || eventTimestamp($event) > eventTimestamp($latest)) {
            $latest = $event;
        }
    }

    return $latest;
}

function baselineEvent(): array
{
    $event = SSN_BASELINE_EVENT;
    $event['distanceKm'] = calculateDistanceKm(
        (float) $event['latitude'],
        (float) $event['longitude']
    );

    return $event;
}

function readLastRelevantEvent(string $file): array
{
    $baseline = baselineEvent();

    if (!is_file($file)) {
        return $baseline;
    }

    $content = file_get_contents($file);
    if (!is_string($content)) {
        return $baseline;
    }

    $stored = json_decode($content, true);
    if (!is_array($stored) || !isset($stored['date'], $stored['time'], $stored['magnitude'])) {
        return $baseline;
    }

    if (eventTimestamp($stored) >= eventTimestamp($baseline)) {
        return $stored;
    }

    saveLastRelevantEvent($file, $baseline);
    return $baseline;
}

function saveLastRelevantEvent(string $file, array $event): void
{
    $json = json_encode(
        $event,
        JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT
    );

    if (!is_string($json)) {
        return;
    }

    $temporary = $file . '.tmp';

    if (@file_put_contents($temporary, $json, LOCK_EX) !== false) {
        @rename($temporary, $file);
    }
}

function updateLastRelevantEvent(string $file, ?array $candidate): array
{
    $stored = readLastRelevantEvent($file);

    if ($candidate !== null && eventTimestamp($candidate) > eventTimestamp($stored)) {
        saveLastRelevantEvent($file, $candidate);
        return $candidate;
    }

    // También crea el archivo persistente en el primer uso.
    if (!is_file($file)) {
        saveLastRelevantEvent($file, $stored);
    }

    return $stored;
}

function xmlEscape(string $value): string
{
    return htmlspecialchars($value, ENT_XML1 | ENT_QUOTES, 'UTF-8');
}

function rememberedItemXml(array $event): string
{
    $magnitude = rtrim(rtrim(number_format((float) $event['magnitude'], 1, '.', ''), '0'), '.');
    $location = (string) $event['location'];
    $date = (string) $event['date'];
    $time = (string) $event['time'];
    $latitude = (string) $event['latitude'];
    $longitude = (string) $event['longitude'];

    return "\n"
        . "    <item data-sas-fie=\"remembered\">\n"
        . "      <title>" . xmlEscape($magnitude . ', ' . $location) . "</title>\n"
        . "      <description><![CDATA[<p>Fecha:" . $date . ' ' . $time . " (Hora de México)</p>]]></description>\n"
        . "      <link>https://x.com/SismologicoMX</link>\n"
        . "      <latitud>" . xmlEscape($latitude) . "</latitud>\n"
        . "      <longitud>" . xmlEscape($longitude) . "</longitud>\n"
        . "    </item>\n";
}

function injectRememberedEvent(string $feed, array $event): string
{
    $item = rememberedItemXml($event);

    $updated = preg_replace('/<\/channel>/i', $item . '</channel>', $feed, 1);

    return is_string($updated) ? $updated : $feed;
}

function syntheticRememberedFeed(array $event): string
{
    return "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n"
        . "<rss version=\"2.0\">\n"
        . "  <channel>\n"
        . "    <title>SAS-FIE · último evento sísmico relevante guardado</title>\n"
        . "    <link>https://x.com/SismologicoMX</link>\n"
        . "    <description>Respaldo local del último evento relevante verificado.</description>\n"
        . rememberedItemXml($event)
        . "  </channel>\n"
        . "</rss>\n";
}

$freshCache = readFeedCache($feedCacheFile, CACHE_TTL_SECONDS);
if ($freshCache !== null) {
    $latest = findLatestRelevantEvent($freshCache);
    $remembered = updateLastRelevantEvent($lastRelevantFile, $latest);

    header('X-SAS-FIE-SSN-Mode: live-cache');
    echo injectRememberedEvent($freshCache, $remembered);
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
    $temporaryFile = $feedCacheFile . '.tmp';

    if (@file_put_contents($temporaryFile, $content, LOCK_EX) !== false) {
        @rename($temporaryFile, $feedCacheFile);
    }

    $latest = findLatestRelevantEvent($content);
    $remembered = updateLastRelevantEvent($lastRelevantFile, $latest);

    header('X-SAS-FIE-SSN-Mode: live');
    echo injectRememberedEvent($content, $remembered);
    exit;
}

$staleCache = readFeedCache($feedCacheFile, STALE_CACHE_MAX_SECONDS);
if ($staleCache !== null) {
    $latest = findLatestRelevantEvent($staleCache);
    $remembered = updateLastRelevantEvent($lastRelevantFile, $latest);

    header('X-SAS-FIE-SSN-Mode: stale');
    echo injectRememberedEvent($staleCache, $remembered);
    exit;
}

// Si el SSN está temporalmente inaccesible y tampoco existe un RSS reciente,
// se conserva la última referencia local en vez de vaciar la tarjeta.
$remembered = updateLastRelevantEvent($lastRelevantFile, null);

header('X-SAS-FIE-SSN-Mode: remembered');
echo syntheticRememberedFeed($remembered);
