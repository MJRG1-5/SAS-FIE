# SAS-FIE

Panel de monitoreo y simulacros con PHP 8.1+, PDO MySQL, MariaDB y MQTT 3.1.1. Interfaz en español e identificadores de base de datos/API en inglés. Los nombres propios, cuentas y tópicos del firmware se conservan.

Los simulacros no requieren la extensión opcional `mbstring`: la validación de nombres y el límite de los errores usan PCRE con Unicode. Para comprobar este caso, ejecuta la prueba de integración con `TEST_WITHOUT_MBSTRING=1` en su entorno.

## Base de datos

- **Base existente:** respalda `sas_fie` y ejecuta **una sola vez** `database/20261105_drills.sql`. Conserva los datos, renombra `simulacros` a `drills` (incluidos índices y restricciones) y agrega `drill_devices` y `drill_runtime`.
- **Instalación nueva:** ejecuta `database/sas_fie_english.sql` sobre una base nueva y vacía `sas_fie`. Contiene el esquema completo y los registros iniciales del dump proporcionado. **No ejecutes ambos archivos.**

Las columnas `creation` y `update` ya están en inglés y se mantienen. El endpoint `/api/simulacros.php` se reemplaza por `/api/drills.php`.

## Ejecutar

Sirve la raíz mediante Herd u otro servidor PHP y mantén en ejecución:

```powershell
php bin/drill-worker.php
```

El worker es necesario para ejecutar y detener simulacros aunque se cierre el navegador. En producción debe funcionar como servicio o mediante un supervisor de procesos. Solo se permite un worker por base de datos.

API y worker leen automáticamente `/etc/sas-fie-worker.env` si existe. Las variables del entorno del proceso tienen prioridad sobre el archivo. Para otra ubicación, define `SASFIE_CONFIG_FILE` con una ruta absoluta en el entorno correspondiente. No se carga un `.env` desde la raíz pública del proyecto.

El archivo usa líneas `SASFIE_CLAVE=valor`, con contraseñas entre comillas dobles y sin interpolación de variables. Para que PHP-FPM/Apache y el worker (usuario `www-data`) puedan leerlo:

```bash
sudo chown root:www-data /etc/sas-fie-worker.env
sudo chmod 640 /etc/sas-fie-worker.env
```

El servicio systemd puede conservar `EnvironmentFile=/etc/sas-fie-worker.env`. Al cambiarlo, reinicia el worker para actualizar las variables que systemd le entrega. El usuario/grupo debe coincidir con el que usa PHP en tu servidor.

En MariaDB de Ubuntu/Debian, `root` puede usar autenticación por socket y no permitir el acceso TCP de `www-data` sin contraseña. Usa una cuenta de aplicación con acceso a `sas_fie`; prueba la conexión desde el mismo host/puerto configurado. Un error de configuración o conexión en CLI ahora termina con código 1 para que el supervisor registre correctamente el fallo.

| Variable | Valor inicial |
| --- | --- |
| SASFIE_DB_HOST | localhost |
| SASFIE_DB_PORT | 3308 |
| SASFIE_DB_NAME | sas_fie |
| SASFIE_DB_USER | root |
| SASFIE_DB_PASS | vacío |
| SASFIE_MQTT_HOST | 148.213.117.102 |
| SASFIE_MQTT_PORT | 1883 |
| SASFIE_MQTT_USER / SASFIE_MQTT_PASS | credenciales del broker existente |
| SASFIE_MQTT_TLS | 0; usar 1 para TLS y configurar su puerto |

El worker usa el listener **MQTT TCP**, no el WebSocket 9001 del panel. Verifica el puerto y acceso del broker de la instalación: 1883 es el valor inicial configurable. Restringe las credenciales de publicación a los ocho tópicos `alarma_sismica/comando/A1/sonido` hasta `A8/sonido`.

Restringe el acceso web a `database/`, `lib/`, `bin/` y `tests/` mediante el servidor. El worker solo acepta CLI.

## Uso

1. Pulsa **Simulacros** e inicia sesión con un administrador existente.
2. Indica nombre, duración de 3 a 120 segundos y todas las alarmas o una selección A1–A8. S0 continúa monitoreando.
3. Confirma la activación física e inicia. El sonido local opcional recupera el tono alternado de 740/880 Hz de la versión anterior.
4. Usa **Detener todas las alarmas del simulacro** para terminar antes del límite. **Silenciar este equipo** afecta únicamente el navegador.

Solo se permite una ejecución activa para evitar órdenes contradictorias. El doble clic sobre una alarma abre este mismo panel con ella seleccionada. Las direcciones antiguas `alarm-control.html?node=A1` redirigen al panel central. S0 mantiene la gráfica existente.

El worker registra ON/OFF por destino. Una falla de activación inicia el apagado de todos los seleccionados, incluidos los ON ambiguos. Los apagados fallidos se reintentan y la ejecución permanece en STOPPING hasta confirmar todos los envíos OFF. Tras reiniciar el worker, la ejecución anterior se detiene; nunca se repite ON automáticamente.

SUCCESS significa que el **broker** confirmó todos los envíos, no que la sirena física haya sonado: el firmware disponible no devuelve ese acuse. Los comandos son QoS 1, no retenidos, y deben ser idempotentes en el firmware. La implementación del transporte sigue la [especificación MQTT 3.1.1 de OASIS](https://docs.oasis-open.org/mqtt/mqtt/v3.1.1/os/mqtt-v3.1.1-os.html).

El hardware debe contar con su propio corte de seguridad: si servidor o red fallan, el software remoto no puede garantizar la recepción de OFF. La duración comienza al iniciar los envíos; no se garantiza simultaneidad entre nodos. El worker solicita apagado al vencer el plazo y reintenta al recuperar conexión.

## API y pruebas

Todos los endpoints requieren administrador activo; las mutaciones requieren JSON:

- `GET /api/drills.php`: ejecución activa, últimos 30 registros, destinos y conexión del worker.
- `POST /api/drills.php`: `{ "name": "Evacuación", "durationSeconds": 8, "deviceCodes": ["A1", "A2"] }`.
- `PATCH /api/drills.php`: `{ "id": 1, "action": "stop" }`. Repetirlo sobre una ejecución terminada no la reactiva.

Las publicaciones del simulacro se hacen desde el servidor. La conexión de monitoreo MQTT preexistente conserva su configuración WebSocket.

Las pruebas de integración usan una base desechable y un broker local simulado, sin publicar en las alarmas reales. Revisa `tests/` para sus instrucciones.

```powershell
$env:PHP_EXE = 'php' # o ruta absoluta al ejecutable PHP
node tests/integration.mjs 'C:\ruta\al\dump\original\sas_fie.sql'
node tests/ui.mjs
```

La primera prueba verifica tanto la migración como la instalación nueva; si se omite la ruta, verifica la instalación nueva. Requiere acceso local para crear/eliminar bases con el prefijo `sas_fie_codex_test_`. La prueba visual sirve una copia con API/audio simulados: abre la URL impresa y comprueba que `#ui-test-result` muestre PASS (el resultado queda fuera del diálogo).
