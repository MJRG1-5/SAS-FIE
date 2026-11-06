<?php
declare(strict_types=1);

function drill_error_message(Throwable $error): string
{
    // Bound the stored error to 500 Unicode characters without requiring mbstring.
    return preg_match('/\A.{0,500}/us', $error->getMessage(), $match) === 1
        ? $match[0]
        : 'No fue posible completar el envío MQTT.';
}

function drill_snapshot(PDO $pdo): array
{
    $runtime = $pdo->query('SELECT active_drill_id, worker_seen_at IS NOT NULL AND worker_seen_at > CURRENT_TIMESTAMP(3) - INTERVAL 30 SECOND AS worker_online FROM drill_runtime WHERE id = 1')->fetch();
    $drills = $pdo->query('SELECT d.*, a.name AS administrator_name,
        UNIX_TIMESTAMP(d.stops_at) * 1000 AS stops_at_ms
        FROM drills d JOIN administrators a ON a.id = d.administrator_id
        ORDER BY d.id DESC LIMIT 30')->fetchAll();
    $targets = $pdo->query('SELECT dd.*, d.code, d.name FROM drill_devices dd JOIN devices d ON d.id = dd.device_id
        WHERE dd.drill_id IN (SELECT id FROM (SELECT id FROM drills ORDER BY id DESC LIMIT 30) recent) ORDER BY d.code')->fetchAll();
    foreach ($drills as &$drill) {
        $drill['targets'] = array_values(array_filter($targets, fn($target) => (string) $target['drill_id'] === (string) $drill['id']));
    }
    unset($drill);
    $active = null;
    foreach ($drills as $drill) if ((string) $drill['id'] === (string) ($runtime['active_drill_id'] ?? '')) $active = $drill;
    return ['drills' => $drills, 'activeDrill' => $active, 'workerOnline' => (bool) ($runtime['worker_online'] ?? false),
        'serverNowMs' => (float) $pdo->query('SELECT UNIX_TIMESTAMP(CURRENT_TIMESTAMP(3)) * 1000')->fetchColumn()];
}

function drill_request_stop(PDO $pdo, int $id): void
{
    $stmt = $pdo->prepare("UPDATE drills SET status = 'STOPPING', stop_requested_at = COALESCE(stop_requested_at, CURRENT_TIMESTAMP(3)) WHERE id = ? AND status IN ('STARTING','IN_PROGRESS','STOPPING')");
    $stmt->execute([$id]);
}
