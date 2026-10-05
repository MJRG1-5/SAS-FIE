<?php

declare(strict_types=1);
require_once __DIR__ . '/bootstrap.php';

api_method('GET');

$rows = db()->query(
    'SELECT device_id, device_code, device_name, device_type_key, device_type_name,
            location_code, location_name, map_x_percent, map_y_percent, mqtt_topic,
            heartbeat_timeout_ms, is_online, last_heartbeat_at, heartbeat_age_ms,
            rssi_dbm, latency_ms, last_payload, status_update
     FROM v_device_dashboard
     ORDER BY device_id'
)->fetchAll();

foreach ($rows as &$row) {
    $row['device_id'] = (int) $row['device_id'];
    $row['heartbeat_timeout_ms'] = (int) $row['heartbeat_timeout_ms'];
    $row['is_online'] = (bool) $row['is_online'];
    $row['heartbeat_age_ms'] = $row['heartbeat_age_ms'] === null ? null : (int) $row['heartbeat_age_ms'];
    $row['rssi_dbm'] = $row['rssi_dbm'] === null ? null : (int) $row['rssi_dbm'];
    $row['latency_ms'] = $row['latency_ms'] === null ? null : (int) $row['latency_ms'];
}
unset($row);

api_json(['devices' => $rows]);
