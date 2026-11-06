<?php

declare(strict_types=1);

const SASFIE_SESSION_TIMEOUT_SECONDS = 1800;

function api_json(array $payload, int $status = 200): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=UTF-8');
    header('Cache-Control: no-store, max-age=0');
    header('X-Content-Type-Options: nosniff');
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function api_fail(string $message, int $status = 400, array $extra = []): never
{
    if (PHP_SAPI === 'cli') {
        fwrite(STDERR, $message . PHP_EOL);
        exit(1);
    }
    api_json(array_merge(['error' => $message], $extra), $status);
}

function api_method(string ...$allowed): string
{
    $method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
    $allowed = array_map('strtoupper', $allowed);

    if (!in_array($method, $allowed, true)) {
        header('Allow: ' . implode(', ', $allowed));
        api_fail('Método no permitido.', 405);
    }

    return $method;
}

function api_input(): array
{
    $raw = file_get_contents('php://input');
    if (!is_string($raw) || trim($raw) === '') {
        return [];
    }

    try {
        $decoded = json_decode($raw, true, 64, JSON_THROW_ON_ERROR);
    } catch (JsonException) {
        api_fail('El cuerpo de la solicitud no contiene JSON válido.', 400);
    }

    if (!is_array($decoded)) {
        api_fail('El cuerpo de la solicitud debe ser un objeto JSON.', 400);
    }

    return $decoded;
}

function file_env_values(): array
{
    static $values = null;
    if ($values !== null) return $values;

    // Shared by PHP-FPM/Apache and CLI. Keep credentials outside the document root.
    $configuredPath = getenv('SASFIE_CONFIG_FILE');
    $path = is_string($configuredPath) ? $configuredPath : '/etc/sas-fie-worker.env';
    if ($path === '' || (!is_file($path) && $configuredPath === false)) return $values = [];
    if (!is_file($path) || !is_readable($path)) {
        error_log('SAS-FIE configuration file is missing or unreadable. Check SASFIE_CONFIG_FILE and file permissions.');
        api_fail('No fue posible leer la configuración del servidor.', 503);
    }

    // RAW preserves passwords literally (including $, # and empty values).
    $parsed = @parse_ini_file($path, false, INI_SCANNER_RAW);
    if (!is_array($parsed)) {
        error_log('SAS-FIE configuration file has invalid syntax.');
        api_fail('La configuración del servidor no tiene un formato válido.', 503);
    }
    $values = [];
    foreach ($parsed as $key => $value) {
        if (str_starts_with((string) $key, 'SASFIE_') && is_string($value)) $values[$key] = $value;
    }
    return $values;
}

function env_value(string $name, string $fallback): string
{
    $value = getenv($name);
    if (is_string($value)) return $value;
    return file_env_values()[$name] ?? $fallback;
}

function db(): PDO
{
    static $pdo = null;

    if ($pdo instanceof PDO) {
        return $pdo;
    }

    $host = env_value('SASFIE_DB_HOST', 'localhost');
    $port = env_value('SASFIE_DB_PORT', '3308');
    $name = env_value('SASFIE_DB_NAME', 'sas_fie');
    $user = env_value('SASFIE_DB_USER', 'root');
    $pass = env_value('SASFIE_DB_PASS', '');

    $dsn = sprintf(
        'mysql:host=%s;port=%s;dbname=%s;charset=utf8mb4',
        $host,
        $port,
        $name
    );

    try {
        $pdo = new PDO($dsn, $user, $pass, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
        ]);
    } catch (PDOException $error) {
        error_log('SAS-FIE database connection failed: ' . $error->getMessage());
        api_fail('No fue posible conectar con la base de datos.', 503);
    }

    return $pdo;
}

function is_https(): bool
{
    if (!empty($_SERVER['HTTPS']) && strtolower((string) $_SERVER['HTTPS']) !== 'off') {
        return true;
    }

    return (string) ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https';
}

function start_session(): void
{
    if (session_status() === PHP_SESSION_ACTIVE) {
        return;
    }

    ini_set('session.use_strict_mode', '1');
    ini_set('session.use_only_cookies', '1');
    ini_set('session.cookie_httponly', '1');
    ini_set('session.cookie_samesite', 'Strict');

    session_name('SASFIESESSID');
    session_set_cookie_params([
        'lifetime' => 0,
        'path' => '/',
        'secure' => is_https(),
        'httponly' => true,
        'samesite' => 'Strict',
    ]);

    session_start();

    $lastActivity = isset($_SESSION['last_activity']) ? (int) $_SESSION['last_activity'] : null;
    if ($lastActivity !== null && (time() - $lastActivity) >= SASFIE_SESSION_TIMEOUT_SECONDS) {
        $_SESSION = [];
        session_regenerate_id(true);
    }
}

function session_user(): ?array
{
    start_session();

    $user = $_SESSION['user'] ?? null;
    if (!is_array($user) || empty($user['id']) || empty($user['username'])) {
        return null;
    }

    $_SESSION['last_activity'] = time();
    return $user;
}

function require_user(): array
{
    $user = session_user();
    if ($user === null) {
        api_fail('Se requiere una sesión válida.', 401);
    }

    return $user;
}

function public_user(array $row): array
{
    return [
        'id' => (string) $row['id'],
        'username' => (string) $row['username'],
        'displayName' => (string) $row['name'],
        'email' => (string) $row['email'],
    ];
}

function mysql_datetime(?string $value, string $field): ?string
{
    if ($value === null || trim($value) === '') {
        return null;
    }

    try {
        $date = new DateTimeImmutable($value);
    } catch (Exception) {
        api_fail("El campo {$field} no contiene una fecha válida.", 422);
    }

    return $date->format('Y-m-d H:i:s.v');
}
