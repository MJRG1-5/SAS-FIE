<?php
// php tests/config.php: no database or network required.
declare(strict_types=1);
require_once dirname(__DIR__) . '/api/bootstrap.php';

function check_config(bool $ok, string $label): void
{
    if (!$ok) throw new RuntimeException($label);
}

if (($argv[1] ?? '') === 'child') {
    check_config(env_value('SASFIE_DB_HOST', 'fallback') === '127.0.0.1', 'File host not loaded');
    check_config(env_value('SASFIE_DB_PORT', '3308') === '3306', 'Web process still using local port');
    check_config(env_value('SASFIE_DB_USER', 'root') === 'process_user', 'Process environment must take precedence');
    check_config(env_value('SASFIE_DB_PASS', 'not-empty') === '', 'Empty password was lost');
    check_config(env_value('SASFIE_MQTT_PASS', '') === 'literal${HOME}#value', 'Password was interpolated');
    check_config(env_value('SASFIE_MQTT_TLS', '1') === '0', 'Zero was treated as absent');
    check_config(env_value('SASFIE_UNKNOWN_SETTING', 'fallback') === 'fallback', 'Missing fallback');
    echo "PASS shared configuration, precedence, empty values and literal passwords\n";
    exit;
}

$file = tempnam(sys_get_temp_dir(), 'sasfie-config-');
try {
    file_put_contents($file, <<<'ENV'
SASFIE_DB_HOST=127.0.0.1
SASFIE_DB_PORT=3306
SASFIE_DB_USER=file_user
SASFIE_DB_PASS=""
SASFIE_MQTT_PASS="literal${HOME}#value"
SASFIE_MQTT_TLS=0
ENV);
    $env = getenv();
    foreach (array_keys($env) as $key) if (str_starts_with($key, 'SASFIE_')) unset($env[$key]);
    $env['SASFIE_CONFIG_FILE'] = $file;
    $env['SASFIE_DB_USER'] = 'process_user';
    $process = proc_open([PHP_BINARY, __FILE__, 'child'], [1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes, null, $env);
    $stdout = stream_get_contents($pipes[1]); fclose($pipes[1]);
    $stderr = stream_get_contents($pipes[2]); fclose($pipes[2]);
    check_config(proc_close($process) === 0, $stdout . $stderr);
    echo $stdout;

    // Verify that a worker boot failure cannot be reported as SUCCESS by systemd.
    $process = proc_open([PHP_BINARY, '-r', 'require $argv[1]; api_fail("expected test failure", 503);', dirname(__DIR__) . '/api/bootstrap.php'], [1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes, null, $env);
    $stdout = stream_get_contents($pipes[1]); fclose($pipes[1]);
    $stderr = stream_get_contents($pipes[2]); fclose($pipes[2]);
    check_config(proc_close($process) === 1 && $stdout === '' && str_contains($stderr, 'expected test failure'), 'CLI failure must exit 1 and use stderr');
    echo "PASS CLI failure returns nonzero status without HTTP JSON\n";
} finally { unlink($file); }
