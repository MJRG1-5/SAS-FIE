<?php

declare(strict_types=1);
require_once dirname(__DIR__) . '/bootstrap.php';

api_method('POST');
$user = require_user();

api_json([
    'user' => $user,
    'accessExpiresAt' => (time() + SASFIE_SESSION_TIMEOUT_SECONDS) * 1000,
]);
