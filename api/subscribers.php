<?php

declare(strict_types=1);
require_once __DIR__ . '/bootstrap.php';

$method = api_method('GET', 'POST', 'PATCH');

if ($method === 'GET') {
    require_user();
    $rows = db()->query(
        'SELECT id, phone_number, email, is_active, creation, `update`
         FROM alert_subscribers
         ORDER BY creation DESC, id DESC'
    )->fetchAll();
    api_json(['subscribers' => $rows]);
}

if ($method === 'POST') {
    $input = api_input();
    $phone = trim((string) ($input['phoneNumber'] ?? $input['phone_number'] ?? ''));
    $email = trim((string) ($input['email'] ?? ''));

    if (!preg_match('/^\+?[0-9]{10,15}$/', $phone)) {
        api_fail('El teléfono debe contener de 10 a 15 dígitos y puede iniciar con +.', 422);
    }
    if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
        api_fail('El correo electrónico no es válido.', 422);
    }

    try {
        $stmt = db()->prepare(
            'INSERT INTO alert_subscribers (phone_number, email, is_active)
             VALUES (:phone, :email, 1)'
        );
        $stmt->execute(['phone' => $phone, 'email' => $email]);
    } catch (PDOException $error) {
        if ((string) $error->getCode() === '23000') {
            api_fail('Ese teléfono o correo ya se encuentra registrado.', 409);
        }
        throw $error;
    }

    api_json(['id' => (string) db()->lastInsertId(), 'registered' => true], 201);
}

require_user();
$input = api_input();
$id = (int) ($input['id'] ?? 0);
$isActive = $input['isActive'] ?? $input['is_active'] ?? null;

if ($id <= 0 || !is_bool($isActive)) {
    api_fail('Indica un id válido y el booleano isActive.', 422);
}

$stmt = db()->prepare('UPDATE alert_subscribers SET is_active = :active WHERE id = :id');
$stmt->execute(['active' => $isActive ? 1 : 0, 'id' => $id]);

if ($stmt->rowCount() === 0) {
    api_fail('No se encontró el registro solicitado o no hubo cambios.', 404);
}

api_json(['updated' => true]);
