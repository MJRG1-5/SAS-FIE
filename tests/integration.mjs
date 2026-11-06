// PHP_EXE=<php binary> node tests/integration.mjs [path/to/original/sas_fie.sql]
// Uses only disposable schemas and a loopback fake MQTT broker; never real hardware.
import assert from 'node:assert/strict';
import net from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import path from 'node:path';

const php = process.env.PHP_EXE || 'php';
const phpOptions = process.env.TEST_WITHOUT_MBSTRING === '1' ? ['-d', 'disable_functions=mb_strlen,mb_substr'] : [];
const schema = `sas_fie_codex_test_${process.pid}_${Date.now()}`;
const env = { ...process.env, SASFIE_DB_HOST: '127.0.0.1', SASFIE_DB_NAME: schema, SASFIE_MQTT_HOST: '127.0.0.1', SASFIE_MQTT_USER: 'test', SASFIE_MQTT_PASS: 'test', SASFIE_MQTT_TLS: '0' };
const root = path.resolve(import.meta.dirname, '..');
const children = [];
let worker;
let cookie = '';
const events = [];
const connections = new Set();
let failOn = false, failOff = false;
function database(action, source) {
  const result = spawnSync(php, ['tests/database.php', action, ...(source ? [source] : [])], { cwd: root, env, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stdout + result.stderr);
}
function child(args) {
  const proc = spawn(php, [...phpOptions, ...args], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
  proc.output = '';
  proc.stdout.on('data', (data) => { proc.output += data; });
  proc.stderr.on('data', (data) => { proc.output += data; });
  children.push(proc);
  return proc;
}
const broker = net.createServer((socket) => {
  connections.add(socket);
  socket.on('error', () => {});
  socket.on('close', () => connections.delete(socket));
  let buffer = Buffer.alloc(0);
  socket.on('data', (data) => {
    buffer = Buffer.concat([buffer, data]);
    while (buffer.length > 1) {
      let size = 0, multiplier = 1, offset = 1, byte;
      do { if (offset >= buffer.length) return; byte = buffer[offset++]; size += (byte & 127) * multiplier; multiplier *= 128; } while (byte & 128);
      if (buffer.length < offset + size) return;
      const type = buffer[0] >> 4, body = buffer.subarray(offset, offset + size);
      buffer = buffer.subarray(offset + size);
      if (type === 1) socket.write(Buffer.from([0x20, 2, 0, 0]));
      if (type === 3) {
        const length = body.readUInt16BE(0), topic = body.subarray(2, 2 + length).toString();
        const packet = body.subarray(2 + length, 4 + length), value = body.subarray(4 + length).toString();
        events.push({ topic, value });
        if ((value === 'ON' && failOn) || (value === 'OFF' && failOff)) socket.destroy();
        else socket.write(Buffer.concat([Buffer.from([0x40, 2]), packet]));
      }
    }
  });
});
await new Promise((resolve) => broker.listen(0, '127.0.0.1', resolve));
env.SASFIE_MQTT_PORT = String(broker.address().port);
const portProbe = net.createServer();
await new Promise((resolve) => portProbe.listen(0, '127.0.0.1', resolve));
const port = portProbe.address().port;
await new Promise((resolve) => portProbe.close(resolve));
const base = `http://127.0.0.1:${port}`;
async function api(method = 'GET', body, endpoint = '/api/drills.php') {
  const response = await fetch(base + endpoint, { method, headers: { ...(cookie ? { Cookie: cookie } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const session = response.headers.get('set-cookie');
  if (session) cookie = session.split(';')[0];
  const data = await response.json();
  return { status: response.status, data };
}
async function until(check, label, timeout = 15000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { const value = await check(); if (value) return value; await delay(150); }
  throw new Error(`Timeout: ${label}\n${worker?.output}`);
}
async function state() { const r = await api(); assert.equal(r.status, 200, JSON.stringify(r.data)); return r.data; }
async function start(codes, seconds = 3, name = 'Integration drill') { return api('POST', { name, durationSeconds: seconds, deviceCodes: codes }); }
async function stopWorker() { if (worker) { const exited = new Promise((r) => worker.once('exit', r)); worker.kill(); await exited; worker = null; } }
async function startWorker() { worker = child(['bin/drill-worker.php']); await until(async () => (await state()).workerOnline, 'worker ready'); }

try {
  if (process.argv[2]) {
    database('setup', path.resolve(process.argv[2]));
    database('drop');
    console.log('PASS migration preserves records and planned start semantics');
  }
  database('setup');
  const server = child(['-S', `127.0.0.1:${port}`, '-t', root]);
  await until(async () => { try { return (await api()).status === 401; } catch { return false; } }, 'PHP server ready');
  assert.equal((await api()).status, 401);
  const login = await api('POST', { username: 'integration_test', password: 'test-password-2026' }, '/api/auth/login.php');
  assert.equal(login.status, 200);
  assert.equal((await start(['A1'])).status, 503);
  await startWorker();
  assert.equal((await start(['S0'])).status, 422);
  assert.equal((await start([])).status, 422);
  assert.equal((await start(['A1'], 121)).status, 422);
  assert.equal((await start(['A1'], 3, 'á'.repeat(151))).status, 422);
  console.log('PASS authentication, worker requirement and input validation');

  let created = await start(['A1', 'A3'], 6, 'á'.repeat(150));
  assert.equal(created.status, 201);
  assert.equal(created.data.activeDrill.name, 'á'.repeat(150));
  const id = created.data.activeDrill.id;
  assert.equal((await start(['A2'])).status, 409);
  await until(async () => (await state()).activeDrill?.status === 'IN_PROGRESS', 'selected ON');
  assert.deepEqual(events.filter((e) => e.value === 'ON').map((e) => e.topic).sort(), ['alarma_sismica/comando/A1/sonido', 'alarma_sismica/comando/A3/sonido']);
  await api('PATCH', { id, action: 'stop' });
  await until(async () => !(await state()).activeDrill, 'manual OFF');
  assert.equal((await state()).drills[0].result, 'SUCCESS');
  assert.equal((await api('PATCH', { id, action: 'stop' })).status, 200);
  console.log('PASS selected targets, overlap prevention, manual stop and idempotent stop');

  events.length = 0;
  assert.equal((await start(Array.from({ length: 8 }, (_, i) => `A${i + 1}`))).status, 201);
  await until(async () => !(await state()).activeDrill, 'all targets automatic OFF');
  assert.equal(events.filter((e) => e.value === 'ON').length, 8);
  assert.equal(events.filter((e) => e.value === 'OFF').length, 8);
  console.log('PASS all eight targets and automatic timeout without browser involvement');

  events.length = 0;
  failOn = true;
  failOff = true;
  assert.equal((await start(['A2', 'A4'])).status, 201);
  await until(async () => (await state()).activeDrill?.targets.some((t) => t.stop_status === 'FAILED'), 'failed OFF recorded');
  assert.equal((await start(['A5'])).status, 409);
  failOn = false; failOff = false;
  await until(async () => !(await state()).activeDrill, 'OFF recovery');
  assert.equal((await state()).drills[0].result, 'FAILED');
  assert.ok(events.some((e) => e.topic.includes('/A4/') && e.value === 'OFF'));
  console.log('PASS ambiguous ON, failed OFF, retry recovery and no false success');

  events.length = 0;
  assert.equal((await start(['A6'], 30)).status, 201);
  await until(async () => (await state()).activeDrill?.status === 'IN_PROGRESS', 'restart fixture');
  await stopWorker();
  await startWorker();
  await until(async () => !(await state()).activeDrill, 'restart shuts down active drill');
  assert.equal(events.filter((e) => e.value === 'ON').length, 1);
  assert.equal(events.filter((e) => e.value === 'OFF').length, 1);
  console.log('PASS worker restart sends OFF without replaying ON');

  // Stop before the worker attempts ON: cancellation must not invent a start time.
  await stopWorker();
  // Heartbeat remains fresh after a forced kill; create and stop before restarting it.
  assert.equal((await start(['A7'], 30)).status, 201);
  const pendingId = (await state()).activeDrill.id;
  await api('PATCH', { id: pendingId, action: 'stop' });
  await startWorker();
  await until(async () => !(await state()).activeDrill, 'cancel before start');
  const cancelled = (await state()).drills[0];
  assert.equal(cancelled.status, 'CANCELLED');
  assert.equal(cancelled.started_at, null);
  assert.equal(cancelled.ended_at, null);
  console.log('PASS cancellation before first activation preserves null start/end');
  console.log('ALL INTEGRATION CHECKS PASSED');
} finally {
  for (const proc of children) if (proc.exitCode === null) proc.kill();
  for (const socket of connections) socket.destroy();
  broker.close();
  await delay(300);
  database('drop');
}
