<?php

declare(strict_types=1);
require_once __DIR__ . '/bootstrap.php';

$method = api_method('GET', 'POST');
require_user();

if ($method === 'GET') {
    $rows = db()->query(
        'SELECT id, username, name, email, is_active, creation, `update`
         FROM administrators
         ORDER BY name, id'
    )->fetchAll();

    api_json(['administrators' => $rows]);
}

$input = api_input();
$name = trim((string) ($input['name'] ?? ''));
$username = trim((string) ($input['username'] ?? ''));
$email = trim((string) ($input['email'] ?? ''));
$password = (string) ($input['password'] ?? '');

if ($name === '' || $username === '' || $email === '' || $password === '') {
    api_fail('Nombre, usuario, correo y contraseña son obligatorios.', 422);
}
if (!preg_match('/^[A-Za-z0-9._-]{3,80}$/', $username)) {
    api_fail('El usuario debe tener de 3 a 80 caracteres y usar solo letras, números, punto, guion o guion bajo.', 422);
}
if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
    api_fail('El correo electrónico no es válido.', 422);
}
if (strlen($password) < 8) {
    api_fail('La contraseña debe tener al menos 8 caracteres.', 422);
}

$hash = password_hash($password, PASSWORD_ARGON2ID, [
    'memory_cost' => 65536,
    'time_cost' => 4,
    'threads' => 1,
]);

try {
    $stmt = db()->prepare(
        'INSERT INTO administrators (username, name, email, password, is_active)
         VALUES (:username, :name, :email, :password, 1)'
    );
    $stmt->execute([
        'username' => $username,
        'name' => $name,
        'email' => $email,
        'password' => $hash,
    ]);
} catch (PDOException $error) {
    if ((string) $error->getCode() === '23000') {
        api_fail('El usuario o correo ya está registrado.', 409);
    }
    throw $error;
}

api_json([
    'administrator' => [
        'id' => (string) db()->lastInsertId(),
        'username' => $username,
        'displayName' => $name,
        'email' => $email,
    ],
], 201);
