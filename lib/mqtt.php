<?php
declare(strict_types=1);

// Small MQTT 3.1.1 publisher. QoS 1 confirms broker receipt, NOT physical actuation.
// Protocol: https://docs.oasis-open.org/mqtt/mqtt/v3.1.1/os/mqtt-v3.1.1-os.html
final class MqttPublisher
{
    private $stream = null;
    private int $packetId = 0;

    private static function string(string $value): string
    {
        return pack('n', strlen($value)) . $value;
    }

    public function __construct(string $host, int $port, string $username, string $password, bool $tls = false)
    {
        $context = stream_context_create(['ssl' => ['verify_peer' => true, 'verify_peer_name' => true]]);
        $this->stream = @stream_socket_client(($tls ? 'tls' : 'tcp') . "://{$host}:{$port}", $errno, $error, 2, STREAM_CLIENT_CONNECT, $context);
        if (!$this->stream) throw new RuntimeException('No fue posible conectar con el broker MQTT.');
        stream_set_timeout($this->stream, 2);
        try {
            $flags = 2 | ($username !== '' ? 128 : 0) | ($password !== '' ? 64 : 0);
            $payload = self::string('sasfie-worker-' . bin2hex(random_bytes(6)));
            if ($username !== '') $payload .= self::string($username);
            if ($password !== '') $payload .= self::string($password);
            $this->send(0x10, self::string('MQTT') . chr(4) . chr($flags) . pack('n', 30) . $payload);
            [$type, $body] = $this->receive();
            if ($type !== 0x20 || strlen($body) !== 2 || ord($body[1]) !== 0) {
                throw new RuntimeException('El broker MQTT rechazó la conexión.');
            }
        } catch (Throwable $error) {
            $this->close();
            throw $error;
        }
    }

    private function read(int $length): string
    {
        $data = '';
        while (strlen($data) < $length) {
            $part = fread($this->stream, $length - strlen($data));
            if ($part === false || $part === '') throw new RuntimeException('El broker MQTT no respondió a tiempo.');
            $data .= $part;
        }
        return $data;
    }

    private function receive(): array
    {
        $type = ord($this->read(1));
        $length = 0;
        $multiplier = 1;
        for ($i = 0; $i < 4; $i++) {
            $byte = ord($this->read(1));
            $length += ($byte & 127) * $multiplier;
            if ($length > 65536) throw new RuntimeException('Paquete MQTT demasiado grande.');
            if (($byte & 128) === 0) return [$type, $this->read($length)];
            $multiplier *= 128;
        }
        throw new RuntimeException('Paquete MQTT no válido.');
    }

    private function send(int $type, string $body): void
    {
        $length = strlen($body);
        $header = chr($type);
        do {
            $byte = $length % 128;
            $length = intdiv($length, 128);
            $header .= chr($byte | ($length > 0 ? 128 : 0));
        } while ($length > 0);
        $packet = $header . $body;
        while ($packet !== '') {
            $written = fwrite($this->stream, $packet);
            if (!$written) throw new RuntimeException('No fue posible enviar el comando MQTT.');
            $packet = substr($packet, $written);
        }
    }

    public function publish(string $topic, string $payload): void
    {
        if ($topic === '' || strpbrk($topic, "+#\0") !== false) throw new InvalidArgumentException('Tópico MQTT no válido.');
        $this->packetId = ($this->packetId % 65535) + 1;
        $id = pack('n', $this->packetId);
        $this->send(0x32, self::string($topic) . $id . $payload); // QoS 1, retain=false
        [$type, $body] = $this->receive();
        if ($type !== 0x40 || $body !== $id) throw new RuntimeException('No se recibió la confirmación MQTT del comando.');
    }

    public function close(): void
    {
        if (is_resource($this->stream)) fclose($this->stream);
        $this->stream = null;
    }

    public function __destruct() { $this->close(); }
}
