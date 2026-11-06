<?php
declare(strict_types=1);
require_once __DIR__ . '/bootstrap.php';
require_once dirname(__DIR__) . '/lib/drills.php';

$method = api_method('GET', 'POST', 'PATCH');
$user = require_user();
$pdo = db();
$account = $pdo->prepare('SELECT id FROM administrators WHERE id = ? AND is_active = 1');
$account->execute([(int) $user['id']]);
if (!$account->fetch()) api_fail('La cuenta está desactivada.', 403);
session_write_close();

try {
    if ($method === 'GET') api_json(drill_snapshot($pdo));
    if (stripos($_SERVER['CONTENT_TYPE'] ?? '', 'application/json') !== 0) api_fail('Se requiere JSON.', 415);
    $input = api_input();
    if ($method === 'PATCH') {
        $id = filter_var($input['id'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
        if (!$id || ($input['action'] ?? '') !== 'stop') api_fail('Indica el simulacro y la acción stop.', 422);
        $exists = $pdo->prepare('SELECT id FROM drills WHERE id = ?');
        $exists->execute([$id]);
        if (!$exists->fetch()) api_fail('No se encontró el simulacro.', 404);
        drill_request_stop($pdo, $id);
        api_json(drill_snapshot($pdo));
    }

    if (!is_string($input['name'] ?? null)) api_fail('El nombre debe ser texto.', 422);
    $name = trim($input['name']);
    $duration = filter_var($input['durationSeconds'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 3, 'max_range' => 120]]);
    $codes = $input['deviceCodes'] ?? [];
    // PCRE Unicode is available without the optional mbstring extension.
    if (preg_match('/\A.{1,150}\z/us', $name) !== 1) api_fail('Escribe un nombre de hasta 150 caracteres.', 422);
    if (!$duration) api_fail('La duración debe estar entre 3 y 120 segundos.', 422);
    if (!is_array($codes) || !array_is_list($codes) || count($codes) < 1 || count($codes) > 8) api_fail('Selecciona entre una y ocho alarmas.', 422);
    foreach ($codes as $code) if (!is_string($code) || !preg_match('/^A[1-8]$/D', $code)) api_fail('La selección contiene una alarma no válida.', 422);
    $codes = array_values(array_unique($codes));
    $pdo->beginTransaction();
    $runtime = $pdo->query('SELECT active_drill_id, worker_seen_at > CURRENT_TIMESTAMP(3) - INTERVAL 30 SECOND AS worker_online FROM drill_runtime WHERE id = 1 FOR UPDATE')->fetch();
    if (!empty($runtime['active_drill_id'])) { $pdo->rollBack(); api_fail('Ya hay un simulacro activo. Deténlo antes de iniciar otro.', 409); }
    if (empty($runtime['worker_online'])) { $pdo->rollBack(); api_fail('El servicio de simulacros está desconectado. Inicia el worker del servidor.', 503); }
    $query = $pdo->prepare('SELECT d.id, d.code FROM devices d JOIN device_types t ON t.id = d.device_type_id WHERE d.is_active = 1 AND t.`key` = \'ALARM_NODE\' AND d.code IN (' . implode(',', array_fill(0, count($codes), '?')) . ') ORDER BY d.code');
    $query->execute($codes);
    $devices = $query->fetchAll();
    if (count($devices) !== count($codes)) { $pdo->rollBack(); api_fail('Una de las alarmas seleccionadas está deshabilitada o no existe.', 422); }
    $stmt = $pdo->prepare("INSERT INTO drills (administrator_id, name, status, duration_seconds) VALUES (?, ?, 'STARTING', ?)");
    $stmt->execute([(int) $user['id'], $name, $duration]);
    $id = (int) $pdo->lastInsertId();
    $target = $pdo->prepare('INSERT INTO drill_devices (drill_id, device_id, command_topic) VALUES (?, ?, ?)');
    foreach ($devices as $device) $target->execute([$id, $device['id'], 'alarma_sismica/comando/' . $device['code'] . '/sonido']);
    $pdo->prepare('UPDATE drill_runtime SET active_drill_id = ? WHERE id = 1')->execute([$id]);
    $pdo->commit();
    api_json(drill_snapshot($pdo), 201);
} catch (Throwable $error) {
    if ($pdo->inTransaction()) $pdo->rollBack();
    $schemaError = $error instanceof PDOException && in_array((string) $error->getCode(), ['42S02', '42S22'], true);
    $code = $schemaError ? 'DRILL_SCHEMA_MISMATCH' : 'DRILL_PROCESSING_FAILED';
    error_log('SAS-FIE drills [' . $code . ']: ' . get_class($error) . ': ' . $error->getMessage());
    api_fail($schemaError
        ? 'La estructura de la base de datos no coincide con la versión de simulacros. Revisa la migración y el registro del servidor.'
        : 'No fue posible procesar el simulacro. Consulta el registro del servidor para identificar la causa.',
        $schemaError ? 503 : 500, ['code' => $code]);
}
