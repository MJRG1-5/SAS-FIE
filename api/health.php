<?php

declare(strict_types=1);
require_once __DIR__ . '/bootstrap.php';

api_method('GET');

try {
    $pdo = db();
    $database = (string) $pdo->query('SELECT DATABASE()')->fetchColumn();
    $tables = (int) $pdo->query(
        "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE()"
    )->fetchColumn();

    api_json([
        'ok' => true,
        'database' => $database,
        'tables' => $tables,
        'authMode' => 'database',
    ]);
} catch (Throwable $error) {
    error_log('SAS-FIE health check failed: ' . $error->getMessage());
    api_fail('La API está activa, pero la base de datos no está disponible.', 503);
}
