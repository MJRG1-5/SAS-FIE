<?php

declare(strict_types=1);
require_once dirname(__DIR__) . '/bootstrap.php';

api_method('POST');
$input = api_input();
$identifier = trim((string) ($input['username'] ?? ''));

if ($identifier === '') {
    api_fail('Ingresa tu nombre de usuario.', 422);
}

$stmt = db()->prepare(
    'SELECT id, username, name, email
     FROM administrators
     WHERE is_active = 1
       AND (username = :identifier OR email = :identifier)
     LIMIT 1'
);
$stmt->execute(['identifier' => $identifier]);
$user = $stmt->fetch();

if (!$user) {
    api_fail('No se encontró el usuario.', 404);
}

api_json(['user' => public_user($user)]);
