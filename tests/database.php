<?php
// Used by integration.mjs. Only creates/drops explicitly named disposable test schemas.
declare(strict_types=1);
$schema = getenv('SASFIE_DB_NAME');
if (!is_string($schema) || !preg_match('/^sas_fie_codex_test_[0-9_]+$/D', $schema)) throw new RuntimeException('Unsafe test schema');
$pdo = new PDO('mysql:host=' . (getenv('SASFIE_DB_HOST') ?: '127.0.0.1') . ';port=' . (getenv('SASFIE_DB_PORT') ?: '3308') . ';charset=utf8mb4', getenv('SASFIE_DB_USER') ?: 'root', getenv('SASFIE_DB_PASS') ?: '', [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
$action = $argv[1] ?? '';
if ($action === 'drop') { $pdo->exec("DROP DATABASE IF EXISTS `{$schema}`"); exit; }
if ($action === 'setup') {
    $pdo->exec("CREATE DATABASE `{$schema}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
    $pdo->exec("USE `{$schema}`");
    if (!empty($argv[2])) {
        $pdo->exec(file_get_contents($argv[2]));
        $pdo->exec("INSERT INTO simulacros (administrator_id, name, status) VALUES (1, 'Migration preservation', 'PLANNED')");
        $sql = file_get_contents(dirname(__DIR__) . '/database/20261105_drills.sql');
    } else $sql = file_get_contents(dirname(__DIR__) . '/database/sas_fie_english.sql');
    $sql = preg_replace('/^(?:CREATE DATABASE IF NOT EXISTS sas_fie[^;]*;|USE sas_fie;)\s*$/m', '', $sql);
    $pdo->exec($sql);
    if (!empty($argv[2])) {
        $row = $pdo->query("SELECT name, started_at FROM drills WHERE name = 'Migration preservation'")->fetch(PDO::FETCH_ASSOC);
        if (!$row || $row['started_at'] !== null) throw new RuntimeException('Migration failed to preserve planned drill');
        if ((int) $pdo->query('SELECT COUNT(*) FROM devices')->fetchColumn() !== 9) throw new RuntimeException('Devices lost');
    }
    $stmt = $pdo->prepare('INSERT INTO administrators (username, name, email, password) VALUES (?, ?, ?, ?)');
    $stmt->execute(['integration_test', 'Integration Test', 'test@example.test', password_hash('test-password-2026', PASSWORD_ARGON2ID)]);
    echo "Schema ready\n";
}
