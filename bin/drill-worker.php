<?php
declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
require_once dirname(__DIR__) . '/api/bootstrap.php';
require_once dirname(__DIR__) . '/lib/drills.php';
require_once dirname(__DIR__) . '/lib/mqtt.php';

$pdo = db();
$lock = 'sasfie-drill-worker-' . $pdo->query('SELECT DATABASE()')->fetchColumn();
$stmt = $pdo->prepare('SELECT GET_LOCK(?, 0)');
$stmt->execute([$lock]);
if (!(int) $stmt->fetchColumn()) { fwrite(STDERR, "Another drill worker is already running.\n"); exit(1); }

// Never replay ON after a crash: the previous publish may have reached the broker.
$pdo->exec("UPDATE drills SET status = 'STOPPING', stop_requested_at = COALESCE(stop_requested_at, CURRENT_TIMESTAMP(3)) WHERE status IN ('STARTING','IN_PROGRESS')");
$lastRetry = 0.0;
fwrite(STDOUT, "SAS-FIE drill worker ready.\n");

function publish_command(string $topic, string $command): void
{
    // Open a short-lived connection for each command: no idle keepalive dependency.
    $mqtt = new MqttPublisher(
        env_value('SASFIE_MQTT_HOST', '148.213.117.102'),
        (int) env_value('SASFIE_MQTT_PORT', '1883'),
        env_value('SASFIE_MQTT_USER', 'alarma_sismica'),
        env_value('SASFIE_MQTT_PASS', 'qwerty'),
        env_value('SASFIE_MQTT_TLS', '0') === '1'
    );
    try { $mqtt->publish($topic, $command); } finally { $mqtt->close(); }
}

try {
    while (true) {
        $pdo->exec('UPDATE drill_runtime SET worker_seen_at = CURRENT_TIMESTAMP(3) WHERE id = 1');
        $drill = $pdo->query('SELECT d.*, d.stops_at <= CURRENT_TIMESTAMP(3) AS expired FROM drills d JOIN drill_runtime r ON r.active_drill_id = d.id WHERE r.id = 1')->fetch();
        if (!$drill) { usleep(250000); continue; }
        $id = (int) $drill['id'];
        if ($drill['status'] === 'STARTING') {
            $pdo->prepare('UPDATE drills SET started_at = CURRENT_TIMESTAMP(3), stops_at = TIMESTAMPADD(SECOND, duration_seconds, CURRENT_TIMESTAMP(3)) WHERE id = ? AND started_at IS NULL')->execute([$id]);
            $targets = $pdo->prepare('SELECT * FROM drill_devices WHERE drill_id = ? ORDER BY device_id');
            $targets->execute([$id]);
            foreach ($targets->fetchAll() as $target) {
                $pdo->exec('UPDATE drill_runtime SET worker_seen_at = CURRENT_TIMESTAMP(3) WHERE id = 1');
                $state = $pdo->prepare('SELECT status, stops_at <= CURRENT_TIMESTAMP(3) AS expired FROM drills WHERE id = ?');
                $state->execute([$id]);
                $current = $state->fetch();
                if ($current['status'] !== 'STARTING' || $current['expired']) { drill_request_stop($pdo, $id); break; }
                if ($target['start_status'] !== 'PENDING') continue;
                $pdo->prepare("UPDATE drill_devices SET start_status = 'SENDING' WHERE drill_id = ? AND device_id = ?")->execute([$id, $target['device_id']]);
                try {
                    publish_command($target['command_topic'], 'ON');
                    $pdo->prepare("UPDATE drill_devices SET start_status = 'SENT', start_sent_at = CURRENT_TIMESTAMP(3) WHERE drill_id = ? AND device_id = ?")->execute([$id, $target['device_id']]);
                } catch (Throwable $error) {
                    $pdo->prepare("UPDATE drill_devices SET start_status = 'FAILED', last_error = ? WHERE drill_id = ? AND device_id = ?")->execute([mb_substr($error->getMessage(), 0, 500), $id, $target['device_id']]);
                    drill_request_stop($pdo, $id);
                    break;
                }
            }
            $pdo->prepare("UPDATE drills SET status = 'IN_PROGRESS' WHERE id = ? AND status = 'STARTING'")->execute([$id]);
        }
        // Re-read after start, because the operator may have requested stop meanwhile.
        $state = $pdo->prepare('SELECT status, stops_at <= CURRENT_TIMESTAMP(3) AS expired FROM drills WHERE id = ?');
        $state->execute([$id]);
        $current = $state->fetch();
        if ($current['expired']) drill_request_stop($pdo, $id);
        if (($current['status'] === 'STOPPING' || $current['expired']) && microtime(true) - $lastRetry >= 2) {
            $lastRetry = microtime(true);
            $targets = $pdo->prepare("SELECT * FROM drill_devices WHERE drill_id = ? AND stop_status <> 'SENT' ORDER BY device_id");
            $targets->execute([$id]);
            foreach ($targets->fetchAll() as $target) {
                $pdo->exec('UPDATE drill_runtime SET worker_seen_at = CURRENT_TIMESTAMP(3) WHERE id = 1');
                try {
                    // OFF goes to EVERY selected target, including ambiguous/failed ONs.
                    publish_command($target['command_topic'], 'OFF');
                    $pdo->prepare("UPDATE drill_devices SET stop_status = 'SENT', stop_sent_at = CURRENT_TIMESTAMP(3), stop_attempts = stop_attempts + 1 WHERE drill_id = ? AND device_id = ?")->execute([$id, $target['device_id']]);
                } catch (Throwable $error) {
                    $pdo->prepare("UPDATE drill_devices SET stop_status = 'FAILED', stop_attempts = stop_attempts + 1, last_error = ? WHERE drill_id = ? AND device_id = ?")->execute([mb_substr($error->getMessage(), 0, 500), $id, $target['device_id']]);
                }
            }
            $stats = $pdo->prepare("SELECT COUNT(*) AS total, SUM(start_status = 'SENT') AS sent, SUM(start_status = 'PENDING') AS unattempted, SUM(stop_status <> 'SENT') AS pending FROM drill_devices WHERE drill_id = ?");
            $stats->execute([$id]);
            $counts = $stats->fetch();
            if ((int) $counts['pending'] === 0) {
                $sent = (int) $counts['sent'];
                $cancelled = (int) $counts['unattempted'] === (int) $counts['total'];
                $result = $cancelled ? 'PENDING' : ($sent === (int) $counts['total'] ? 'SUCCESS' : ($sent > 0 ? 'PARTIAL' : 'FAILED'));
                $pdo->beginTransaction();
                $pdo->prepare("UPDATE drills SET status = ?, result = ?, ended_at = IF(started_at IS NULL, NULL, CURRENT_TIMESTAMP(3)) WHERE id = ?")->execute([$cancelled ? 'CANCELLED' : ($result === 'SUCCESS' ? 'COMPLETED' : 'FAILED'), $result, $id]);
                $pdo->prepare('UPDATE drill_runtime SET active_drill_id = NULL WHERE id = 1 AND active_drill_id = ?')->execute([$id]);
                $pdo->commit();
            }
        }
        usleep(250000);
    }
} catch (Throwable $error) {
    if ($pdo->inTransaction()) $pdo->rollBack();
    fwrite(STDERR, 'Worker stopped: ' . $error->getMessage() . "\n");
    exit(1);
} finally {
    // Connection close releases the advisory lock even on an unhandled shutdown.
    $pdo->exec('UPDATE drill_runtime SET worker_seen_at = NULL WHERE id = 1');
}
