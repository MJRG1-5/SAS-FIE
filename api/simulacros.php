<?php

declare(strict_types=1);
require_once __DIR__ . '/bootstrap.php';

$method = api_method('GET', 'POST', 'PATCH');
$user = require_user();
$pdo = db();

if ($method === 'GET') {
    $limit = max(1, min(200, (int) ($_GET['limit'] ?? 50)));
    $status = strtoupper(trim((string) ($_GET['status'] ?? '')));

    $sql = 'SELECT s.id, s.name, s.scheduled_at, s.started_at, s.ended_at,
                   s.status, s.result, s.participants_count, s.description,
                   s.observations, s.seismic_event_id, s.creation, s.`update`,
                   a.id AS administrator_id, a.username AS administrator_username,
                   a.name AS administrator_name
            FROM simulacros s
            INNER JOIN administrators a ON a.id = s.administrator_id';
    $params = [];

    if ($status !== '') {
        $sql .= ' WHERE s.status = :status';
        $params['status'] = $status;
    }

    $sql .= ' ORDER BY s.started_at DESC, s.id DESC LIMIT ' . $limit;
    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    api_json(['simulacros' => $stmt->fetchAll()]);
}

$allowedStatuses = ['PLANNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'];
$allowedResults = ['PENDING', 'SUCCESS', 'PARTIAL', 'FAILED'];

if ($method === 'POST') {
    $input = api_input();
    $name = trim((string) ($input['name'] ?? ''));
    $status = strtoupper(trim((string) ($input['status'] ?? 'IN_PROGRESS')));
    $result = strtoupper(trim((string) ($input['result'] ?? 'PENDING')));
    $scheduledAt = mysql_datetime(isset($input['scheduledAt']) ? (string) $input['scheduledAt'] : null, 'scheduledAt');
    $startedAt = mysql_datetime(isset($input['startedAt']) ? (string) $input['startedAt'] : (new DateTimeImmutable())->format(DATE_ATOM), 'startedAt');
    $endedAt = mysql_datetime(isset($input['endedAt']) ? (string) $input['endedAt'] : null, 'endedAt');
    $participants = isset($input['participantsCount']) && $input['participantsCount'] !== ''
        ? (int) $input['participantsCount']
        : null;
    $seismicEventId = isset($input['seismicEventId']) && $input['seismicEventId'] !== ''
        ? (int) $input['seismicEventId']
        : null;

    if ($name === '') {
        api_fail('El nombre del simulacro es obligatorio.', 422);
    }
    if (!in_array($status, $allowedStatuses, true)) {
        api_fail('Estado de simulacro no válido.', 422);
    }
    if (!in_array($result, $allowedResults, true)) {
        api_fail('Resultado de simulacro no válido.', 422);
    }
    if ($participants !== null && $participants < 0) {
        api_fail('participantsCount no puede ser negativo.', 422);
    }

    $stmt = $pdo->prepare(
        'INSERT INTO simulacros
            (administrator_id, seismic_event_id, name, scheduled_at, started_at, ended_at,
             status, result, participants_count, description, observations)
         VALUES
            (:administrator_id, :seismic_event_id, :name, :scheduled_at, :started_at, :ended_at,
             :status, :result, :participants_count, :description, :observations)'
    );
    $stmt->execute([
        'administrator_id' => (int) $user['id'],
        'seismic_event_id' => $seismicEventId,
        'name' => $name,
        'scheduled_at' => $scheduledAt,
        'started_at' => $startedAt,
        'ended_at' => $endedAt,
        'status' => $status,
        'result' => $result,
        'participants_count' => $participants,
        'description' => isset($input['description']) ? trim((string) $input['description']) : null,
        'observations' => isset($input['observations']) ? trim((string) $input['observations']) : null,
    ]);

    api_json(['id' => (string) $pdo->lastInsertId(), 'created' => true], 201);
}

$input = api_input();
$id = (int) ($input['id'] ?? 0);
if ($id <= 0) {
    api_fail('El id del simulacro es obligatorio.', 422);
}

$fields = [];
$params = ['id' => $id];

if (array_key_exists('name', $input)) {
    $name = trim((string) $input['name']);
    if ($name === '') api_fail('El nombre no puede estar vacío.', 422);
    $fields[] = 'name = :name';
    $params['name'] = $name;
}
if (array_key_exists('status', $input)) {
    $status = strtoupper(trim((string) $input['status']));
    if (!in_array($status, $allowedStatuses, true)) api_fail('Estado de simulacro no válido.', 422);
    $fields[] = 'status = :status';
    $params['status'] = $status;
}
if (array_key_exists('result', $input)) {
    $result = strtoupper(trim((string) $input['result']));
    if (!in_array($result, $allowedResults, true)) api_fail('Resultado de simulacro no válido.', 422);
    $fields[] = 'result = :result';
    $params['result'] = $result;
}
foreach (['scheduledAt' => 'scheduled_at', 'startedAt' => 'started_at', 'endedAt' => 'ended_at'] as $jsonField => $column) {
    if (array_key_exists($jsonField, $input)) {
        $fields[] = "{$column} = :{$column}";
        $params[$column] = mysql_datetime($input[$jsonField] === null ? null : (string) $input[$jsonField], $jsonField);
    }
}
if (array_key_exists('participantsCount', $input)) {
    $participants = $input['participantsCount'] === null || $input['participantsCount'] === '' ? null : (int) $input['participantsCount'];
    if ($participants !== null && $participants < 0) api_fail('participantsCount no puede ser negativo.', 422);
    $fields[] = 'participants_count = :participants_count';
    $params['participants_count'] = $participants;
}
foreach (['description', 'observations'] as $column) {
    if (array_key_exists($column, $input)) {
        $fields[] = "{$column} = :{$column}";
        $params[$column] = $input[$column] === null ? null : trim((string) $input[$column]);
    }
}

if (!$fields) {
    api_fail('No se enviaron campos para actualizar.', 422);
}

$stmt = $pdo->prepare('UPDATE simulacros SET ' . implode(', ', $fields) . ' WHERE id = :id');
$stmt->execute($params);

if ($stmt->rowCount() === 0) {
    $exists = $pdo->prepare('SELECT id FROM simulacros WHERE id = :id');
    $exists->execute(['id' => $id]);
    if (!$exists->fetch()) api_fail('No se encontró el simulacro.', 404);
}

api_json(['updated' => true]);
