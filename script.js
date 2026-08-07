const MQTT_HOST = "ws://148.213.117.102:9001/mqtt";
const MQTT_USER = "alarma_sismica";
const MQTT_PASS = "qwerty";

// Código que enciende temporalmente A1-A8 y S0.
const ACTIVATION_VALUE = "014657";

// Si un nodo no vuelve a recibir 014657 antes de 2 segundos, se apaga.
const HEARTBEAT_TIMEOUT_MS = 2_000;
const heartbeatTimers = new Map();

const ALARM_ZONES = ["A1", "A2", "A3", "A4", "A5", "A6", "A7", "A8"];
const SENSOR_ZONES = ["S0"];
const ZONES = [...ALARM_ZONES, ...SENSOR_ZONES];

// Tópico independiente para el label de Estado general.
const GENERAL_STATUS_TOPIC = "alarma_sismica/estado_general";
let generalSensorStatus = "offline";
const sessionStartedAt = Date.now();

console.info("SAS-FIE MQTT UI v2026.08.04-1 cargado");

function statusFromActivationValue(value) {
  return value === ACTIVATION_VALUE ? "online" : "offline";
}

function statusFromGeneralValue(value) {
  const normalized = String(value).trim().toUpperCase();

  if (["ONLINE", "ON", "1", "TRUE", ACTIVATION_VALUE].includes(normalized)) {
    return "online";
  }

  if (["OFFLINE", "OFF", "0", "FALSE", "104657"].includes(normalized)) {
    return "offline";
  }

  return null;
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
  const status = statusFromActivationValue(value);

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
  const isOnline = status === "online";
  const label = isOnline ? "ONLINE" : "OFFLINE";
  const statusClass = isOnline ? "ok" : "err";

  // Nodo colocado sobre el plano.
  const node = document.getElementById(nodeId);
  if (node) {
    node.classList.remove("online", "offline");
    node.classList.add(status);
  }

  // Punto de la lista lateral.
  const dot = document.getElementById(`dot-${nodeId}`);
  if (dot) {
    dot.classList.remove("green", "red");
    dot.classList.add(isOnline ? "green" : "red");
  }

  // Label ONLINE/OFFLINE de la lista lateral.
  const listStatus = document.getElementById(`listStatus-${nodeId}`);
  if (listStatus) {
    listStatus.textContent = label;
    listStatus.classList.remove("ok", "err");
    listStatus.classList.add(statusClass);
  }

  // Label del tooltip del nodo en el plano.
  const tooltipStatus = node?.querySelector(".tooltip-status");
  if (tooltipStatus) {
    tooltipStatus.textContent = label;
    tooltipStatus.classList.remove("ok", "err");
    tooltipStatus.classList.add(statusClass);
  }

  // La tarjeta y el resumen del sensor principal conservan su funcionamiento.
  if (nodeId === "S0") {
    updateS0Status(status);
  }

  if (updateUi) {
    updateLastUpdate();
    updateAlarmSummary();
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

function setGeneralSensorStatus(status, updateUi = true) {
  generalSensorStatus = status;

  const label = status === "online" ? "ONLINE" : "OFFLINE";
  const statusClass = status === "online" ? "ok" : "err";

  ["systemStatus", "systemStatusSummary"].forEach((elementId) => {
    const element = document.getElementById(elementId);
    if (!element) return;

    element.textContent = label;
    element.classList.remove("ok", "warn", "err");
    element.classList.add(statusClass);
  });

  if (updateUi) {
    updateLastUpdate();
  }
}

function applyGeneralSensorValue(value) {
  const status = statusFromGeneralValue(value);

  if (!status) {
    console.warn(
      `Estado general ignorado. Valor no reconocido: ${String(value).trim() || "vacío"}`
    );
    return null;
  }

  setGeneralSensorStatus(status);
  return status;
}

function setAllNodes(value) {
  let status = "offline";

  ZONES.forEach((zone) => {
    status = applyNodeValue(zone, value, false);
  });

  updateLastUpdate();
  updateAlarmSummary();

  return status;
}

function initializeAllNodesOffline() {
  ZONES.forEach((zone) => {
    clearNodeHeartbeat(zone);
    setNodeStatus(zone, "offline", false);
  });

  setGeneralSensorStatus(generalSensorStatus, false);
  updateLastUpdate();
  updateAlarmSummary();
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

function updateAlarmSummary() {
  const activeAlarmCount = ALARM_ZONES.filter((zone) => {
    const node = document.getElementById(zone);
    const dot = document.getElementById(`dot-${zone}`);

    return Boolean(
      node?.classList.contains("online") || dot?.classList.contains("green")
    );
  }).length;

  setText("activeAlarmCount", String(activeAlarmCount));
  setText("alarmCountBadge", `${activeAlarmCount}/${ALARM_ZONES.length} activas`);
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
  const parts = topic.split("/").filter(Boolean);

  if (parts[0] !== "alarma_sismica") {
    console.warn("Tópico MQTT no reconocido:", topic);
    return;
  }

  // Nuevo tópico persistente para Estado general.
  if (
    topic === GENERAL_STATUS_TOPIC ||
    (parts[1] === "estado" && ["general", "sistema"].includes(parts[2]))
  ) {
    const status = applyGeneralSensorValue(value);
    console.log(
      `Estado general: ${status || "ignorado"} (valor recibido: ${value || "vacío"})`
    );
    return;
  }

  // Tópicos existentes: alarma_sismica/A1 ... A8, S0 y todos.
  const target = parts[1];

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

    client.subscribe("alarma_sismica/#", { qos: 1 }, (error) => {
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

// Estado seguro de arranque: ningún mensaje recibido = todo OFFLINE.
initializeAllNodesOffline();
updateSessionUptime();
setInterval(updateSessionUptime, 1000);
connectMqtt();
