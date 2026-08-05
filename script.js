const MQTT_HOST = "ws://148.213.117.102:9001/mqtt";
const MQTT_USER = "alarma_sismica";
const MQTT_PASS = "qwerty";

// Único valor que enciende un nodo.
const ACTIVATION_VALUE = "014657";

// Cada nodo debe volver a recibir el código válido antes de 2 segundos.
// Si no llega un nuevo heartbeat, se apaga automáticamente.
const HEARTBEAT_TIMEOUT_MS = 2_000;
const heartbeatTimers = new Map();

const ALARM_ZONES = ["A1", "A2", "A3", "A4", "A5", "A6", "A7", "A8"];
const SENSOR_ZONES = ["S0"];
const ZONES = [...ALARM_ZONES, ...SENSOR_ZONES];
const sessionStartedAt = Date.now();

function statusFromValue(value) {
  return value === ACTIVATION_VALUE ? "online" : "offline";
}

function setText(elementId, value) {
  const element = document.getElementById(elementId);
  if (element) element.textContent = value;
}

function clearNodeHeartbeat(nodeId) {
  const timerId = heartbeatTimers.get(nodeId);

  if (timerId) {
    clearTimeout(timerId);
  }

  heartbeatTimers.delete(nodeId);
}

function scheduleNodeExpiration(nodeId) {
  clearNodeHeartbeat(nodeId);

  const timerId = setTimeout(() => {
    heartbeatTimers.delete(nodeId);
    setNodeStatus(nodeId, "offline");
    console.warn(
      `${nodeId}: apagado automáticamente por no recibir ${ACTIVATION_VALUE} durante 2 segundos`
    );
  }, HEARTBEAT_TIMEOUT_MS);

  heartbeatTimers.set(nodeId, timerId);
}

function applyNodeValue(nodeId, value, updateUi = true) {
  const status = statusFromValue(value);

  if (status === "online") {
    setNodeStatus(nodeId, "online", updateUi);
    scheduleNodeExpiration(nodeId);
  } else {
    clearNodeHeartbeat(nodeId);
    setNodeStatus(nodeId, "offline", updateUi);
  }

  return status;
}

function setNodeStatus(nodeId, status, updateUi = true) {
  const node = document.getElementById(nodeId);
  if (!node) return;

  node.classList.remove("online", "offline");
  node.classList.add(status);

  const isOnline = status === "online";
  const label = isOnline ? "ONLINE" : "OFFLINE";

  const dot = document.getElementById(`dot-${nodeId}`);
  if (dot) {
    dot.classList.remove("green", "red");
    dot.classList.add(isOnline ? "green" : "red");
  }

  const listStatus = document.getElementById(`listStatus-${nodeId}`);
  if (listStatus) {
    listStatus.textContent = label;
    listStatus.classList.remove("ok", "err");
    listStatus.classList.add(isOnline ? "ok" : "err");
  }

  const tooltipStatus = node.querySelector(".tooltip-status");
  if (tooltipStatus) {
    tooltipStatus.textContent = label;
    tooltipStatus.classList.remove("ok", "err");
    tooltipStatus.classList.add(isOnline ? "ok" : "err");
  }

  if (nodeId === "S0") {
    updateS0Status(status);
  }

  if (updateUi) {
    updateLastUpdate();
    updateSystemStatus();
  }
}

function updateS0Status(status) {
  const label = status === "online" ? "ONLINE" : "OFFLINE";
  const statusClass = status === "online" ? "ok" : "err";

  ["s0PanelStatus", "s0TooltipStatus", "s0SummaryStatus"].forEach((elementId) => {
    const element = document.getElementById(elementId);
    if (!element) return;

    element.textContent = label;
    element.classList.remove("ok", "err");
    element.classList.add(statusClass);
  });
}

function setAllNodes(value) {
  const status = statusFromValue(value);

  ZONES.forEach((zone) => {
    applyNodeValue(zone, value, false);
  });

  updateLastUpdate();
  updateSystemStatus();

  return status;
}

function initializeAllNodesOffline() {
  ZONES.forEach((zone) => {
    clearNodeHeartbeat(zone);
    setNodeStatus(zone, "offline", false);
  });

  updateLastUpdate();
  updateSystemStatus();
}

function updateLastUpdate() {
  const now = new Date();
  setText(
    "lastUpdate",
    now.toLocaleTimeString("es-MX", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
  );
}

function updateSystemStatus() {
  const activeAlarmCount = ALARM_ZONES.filter((zone) => {
    const node = document.getElementById(zone);
    return node && node.classList.contains("online");
  }).length;

  const s0Node = document.getElementById("S0");
  const s0Offline = Boolean(s0Node && s0Node.classList.contains("offline"));

  let label = "NORMAL";
  let statusClass = "ok";

  if (s0Offline) {
    label = "SENSOR OFFLINE";
    statusClass = "err";
  } else if (activeAlarmCount === 0) {
    label = "NORMAL";
    statusClass = "ok";
  } else if (activeAlarmCount < ALARM_ZONES.length) {
    label = "ALERTA PARCIAL";
    statusClass = "warn";
  } else {
    label = "ALERTA GENERAL";
    statusClass = "err";
  }

  ["systemStatus", "systemStatusSummary"].forEach((elementId) => {
    const element = document.getElementById(elementId);
    if (!element) return;

    element.textContent = label;
    element.classList.remove("ok", "warn", "err");
    element.classList.add(statusClass);
  });

  setText("activeAlarmCount", String(activeAlarmCount));
  setText("alarmCountBadge", `${activeAlarmCount}/8 activas`);
}

function updateNetworkStatus(state) {
  const states = {
    connected: { panel: "CONECTADO", header: "Conectado", className: "ok" },
    connecting: { panel: "CONECTANDO", header: "Conectando", className: "warn" },
    reconnecting: { panel: "RECONECTANDO", header: "Reconectando", className: "warn" },
    offline: { panel: "SIN CONEXIÓN", header: "Sin conexión", className: "err" },
    error: { panel: "ERROR", header: "Error de conexión", className: "err" },
  };

  const resolved = states[state] || states.offline;
  setText("mqttStatus", resolved.panel);
  setText("mqttHeaderStatus", resolved.header);

  const panelStatus = document.getElementById("mqttStatus");
  const headerDot = document.getElementById("mqttHeaderDot");

  [panelStatus, headerDot].forEach((element) => {
    if (!element) return;
    element.classList.remove("ok", "warn", "err");
    element.classList.add(resolved.className);
  });
}

function updateSessionUptime() {
  const elapsedSeconds = Math.floor((Date.now() - sessionStartedAt) / 1000);
  const hours = String(Math.floor(elapsedSeconds / 3600)).padStart(2, "0");
  const minutes = String(Math.floor((elapsedSeconds % 3600) / 60)).padStart(2, "0");
  const seconds = String(elapsedSeconds % 60).padStart(2, "0");
  setText("sessionUptime", `${hours}:${minutes}:${seconds}`);
}

function handleMqttMessage(topic, message) {
  const value = message.toString().trim();
  const parts = topic.split("/");
  const target = parts[1];

  // Solo 014657 enciende y reinicia el heartbeat de 2 segundos.
  // 104657, 0, 1, vacío o cualquier otro valor apagan inmediatamente.
  if (target === "todos") {
    const status = setAllNodes(value);
    console.log(`Todos los nodos: ${status} (valor recibido: ${value || "vacío"})`);
    return;
  }

  if (ZONES.includes(target)) {
    const status = applyNodeValue(target, value);
    console.log(`${target}: ${status} (valor recibido: ${value || "vacío"})`);
    return;
  }

  console.warn("Tópico MQTT no reconocido:", topic);
}

function connectMqtt() {
  updateNetworkStatus("connecting");

  if (typeof mqtt === "undefined") {
    updateNetworkStatus("error");
    console.error("MQTT.js no cargó. Revisa conexión a internet o el CDN.");
    return;
  }

  const client = mqtt.connect(MQTT_HOST, {
    username: MQTT_USER,
    password: MQTT_PASS,
    reconnectPeriod: 2000,
    connectTimeout: 5000,
    clean: true,
  });

  client.on("connect", () => {
    updateNetworkStatus("connected");
    console.log("Conectado a Mosquitto por WebSockets");

    client.subscribe("alarma_sismica/#", (error) => {
      if (error) {
        updateNetworkStatus("error");
        console.error("Error al suscribirse:", error);
      } else {
        console.log("Suscrito a alarma_sismica/#");
      }
    });
  });

  client.on("message", (topic, message) => {
    handleMqttMessage(topic, message);
  });

  client.on("error", (error) => {
    updateNetworkStatus("error");
    console.error("Error MQTT:", error);
  });

  client.on("reconnect", () => {
    updateNetworkStatus("reconnecting");
    console.log("Reconectando a Mosquitto...");
  });

  client.on("offline", () => {
    updateNetworkStatus("offline");
    console.warn("Cliente MQTT desconectado");
  });

  client.on("close", () => {
    updateNetworkStatus("offline");
  });
}

function openVibrationsWindow() {
  window.open("vibrations.html", "VibrationsWindow", "width=800,height=500");
}

const sensorNode = document.getElementById("S0");
if (sensorNode) {
  sensorNode.addEventListener("click", openVibrationsWindow);
  sensorNode.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      openVibrationsWindow();
    }
  });
}

// Estado seguro de arranque: ningún mensaje recibido = todos apagados.
initializeAllNodesOffline();
updateSessionUptime();
setInterval(updateSessionUptime, 1000);
connectMqtt();
