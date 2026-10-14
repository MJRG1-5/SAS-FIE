<?php

declare(strict_types=1);
require_once dirname(__DIR__) . '/bootstrap.php';

api_method('POST');
$input = api_input();
$identifier = trim((string) ($input['username'] ?? ''));
$password = (string) ($input['password'] ?? '');

if ($identifier === '' || $password === '') {
    api_fail('Ingresa usuario y contraseña.', 422);
}

$stmt = db()->prepare(
    'SELECT id, username, name, email, password
     FROM administrators
     WHERE is_active = 1
       AND (username = :username OR email = :email)
     LIMIT 1'
);

$stmt->execute([
    'username' => $identifier,
    'email' => $identifier,
]);

$row = $stmt->fetch();

if (!$row || !password_verify($password, (string) $row['password'])) {
    api_fail('Credenciales inválidas.', 401);
}

start_session();
session_regenerate_id(true);
$user = public_user($row);
$_SESSION['user'] = $user;
$_SESSION['last_activity'] = time();

api_json([
    'user' => $user,
    'accessExpiresAt' => (time() + SASFIE_SESSION_TIMEOUT_SECONDS) * 1000,
]);
