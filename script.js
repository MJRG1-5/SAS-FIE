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

const NODE_NAMES = Object.freeze({
  A1: "Alarma A1 · Centro de Cómputo",
  A2: "Alarma A2 · Dirección",
  A3: "Alarma A3 · Cubículos",
  A4: "Alarma A4 · Lab. Instrumentación",
  A5: "Alarma A5 · Cómputo Alterno",
  A6: "Alarma A6 · Lab. Electrónica",
  A7: "Alarma A7 · FIE planta alta",
  A8: "Alarma A8 · FIE planta baja",
  S0: "Sensor principal S0",
});

// Se inicializa en null para que el estado OFFLINE de arranque no genere toasts falsos.
const nodeStatuses = new Map(ZONES.map((zone) => [zone, null]));
const mqttSeenZones = new Set();

// Tópico independiente para el label de Estado general.
const GENERAL_STATUS_TOPIC = "alarma_sismica/estado_general";
let generalSensorStatus = "offline";
const sessionStartedAt = Date.now();

// Integración independiente con el Servicio Sismológico Nacional (SSN).
// El navegador consulta un proxy local para evitar bloqueos CORS del RSS oficial.
const SSN_FEED_PROXY_URL = "/ssn-feed.php";
const DEVICES_API_URL = "/api/devices.php";
const SSN_REFRESH_INTERVAL_MS = 5 * 60 * 1000;

// Filtro geográfico del monitoreo externo.
// Punto de referencia: Manzanillo, Colima. El radio puede ajustarse sin tocar el resto del sistema.
const SSN_REFERENCE_POINT = Object.freeze({
  latitude: 19.052,
  longitude: -104.316,
});
const SSN_MAX_DISTANCE_KM = 250;
const SSN_NEAR_DISTANCE_KM = 30;
const SSN_NEAR_MIN_MAGNITUDE = 3.0;
const SSN_MID_DISTANCE_KM = 100;
const SSN_MID_MIN_MAGNITUDE = 3.5;
const SSN_FAR_MIN_MAGNITUDE = 4.0;

function setSsnBadge(label, state = "idle") {
  const badge = document.getElementById("ssnEventBadge");
  if (!badge) return;

  badge.textContent = label;
  badge.classList.remove("ssn-live", "ssn-error");

  if (state === "live") badge.classList.add("ssn-live");
  if (state === "error") badge.classList.add("ssn-error");
}

function decodeSsnHtml(value) {
  const parser = new DOMParser();
  const documentFragment = parser.parseFromString(String(value || ""), "text/html");
  return (documentFragment.body.textContent || "").replace(/\s+/g, " ").trim();
}

function normalizeSsnText(value) {
  return decodeSsnHtml(value)
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function firstSsnMatch(text, patterns) {
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match) return match;
  }

  return null;
}

function parseSsnDateTime(text) {
  const isoMatch = text.match(/(\d{4}-\d{2}-\d{2})[T,\s]+(\d{1,2}:\d{2}:\d{2})/);
  if (isoMatch) {
    return { date: isoMatch[1], time: isoMatch[2].padStart(8, "0") };
  }

  const shortMatch = text.match(/(\d{1,2})[\/-](\d{1,2})[\/-](\d{2,4})[^\d]+(\d{1,2}:\d{2}:\d{2})/);
  if (!shortMatch) return null;

  const year = shortMatch[3].length === 2 ? `20${shortMatch[3]}` : shortMatch[3];
  const month = String(shortMatch[2]).padStart(2, "0");
  const day = String(shortMatch[1]).padStart(2, "0");

  return { date: `${year}-${month}-${day}`, time: shortMatch[4].padStart(8, "0") };
}

function formatSsnDateTime(dateTime) {
  if (!dateTime) return "No disponible";

  const [year, month, day] = dateTime.date.split("-");
  const monthNames = [
    "ene", "feb", "mar", "abr", "may", "jun",
    "jul", "ago", "sep", "oct", "nov", "dic",
  ];
  const monthName = monthNames[Number(month) - 1] || month;

  return `${Number(day)} ${monthName} ${year} · ${dateTime.time} h`;
}


function getSsnXmlTextByLocalName(item, localNames) {
  const acceptedNames = new Set(localNames.map((name) => name.toLowerCase()));

  for (const element of item.getElementsByTagName("*")) {
    const localName = String(element.localName || element.nodeName || "")
      .split(":")
      .pop()
      .toLowerCase();

    if (!acceptedNames.has(localName)) continue;

    const value = normalizeSsnText(element.textContent);
    if (value) return value;
  }

  return null;
}

function parseSsnNumber(value) {
  if (value === null || value === undefined) return null;

  const normalized = String(value).trim().replace(",", ".");
  const number = Number(normalized);

  return Number.isFinite(number) ? number : null;
}

function parseSsnCoordinates(item, combinedText) {
  let latitude = parseSsnNumber(
    getSsnXmlTextByLocalName(item, ["lat", "latitude", "latitud"])
  );
  let longitude = parseSsnNumber(
    getSsnXmlTextByLocalName(item, ["long", "lon", "lng", "longitude", "longitud"])
  );

  // Respaldo para variantes del RSS que incluyan las coordenadas en el enlace.
  const link = normalizeSsnText(item.querySelector("link")?.textContent);
  if (link && (latitude === null || longitude === null)) {
    try {
      const url = new URL(link, window.location.href);

      if (latitude === null) {
        latitude = parseSsnNumber(
          url.searchParams.get("latitud")
          ?? url.searchParams.get("latitude")
          ?? url.searchParams.get("lat")
        );
      }

      if (longitude === null) {
        longitude = parseSsnNumber(
          url.searchParams.get("longitud")
          ?? url.searchParams.get("longitude")
          ?? url.searchParams.get("long")
          ?? url.searchParams.get("lon")
          ?? url.searchParams.get("lng")
        );
      }
    } catch {
      // El enlace es solo una fuente alternativa; si no puede parsearse se continúa.
    }
  }

  // Último respaldo: algunos formatos del SSN incluyen Latitud/Longitud en la descripción.
  if (latitude === null) {
    const match = combinedText.match(/latitud\s*:?\s*(-?\d+(?:[.,]\d+)?)/i);
    latitude = parseSsnNumber(match?.[1]);
  }

  if (longitude === null) {
    const match = combinedText.match(/longitud\s*:?\s*(-?\d+(?:[.,]\d+)?)/i);
    longitude = parseSsnNumber(match?.[1]);
  }

  const coordinatesAreValid =
    latitude !== null
    && longitude !== null
    && latitude >= -90
    && latitude <= 90
    && longitude >= -180
    && longitude <= 180;

  return coordinatesAreValid ? { latitude, longitude } : null;
}

function calculateSsnDistanceKm(latitude, longitude) {
  const earthRadiusKm = 6371;
  const toRadians = (degrees) => (degrees * Math.PI) / 180;

  const latitudeDelta = toRadians(latitude - SSN_REFERENCE_POINT.latitude);
  const longitudeDelta = toRadians(longitude - SSN_REFERENCE_POINT.longitude);
  const referenceLatitude = toRadians(SSN_REFERENCE_POINT.latitude);
  const eventLatitude = toRadians(latitude);

  const haversine =
    Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(referenceLatitude)
      * Math.cos(eventLatitude)
      * Math.sin(longitudeDelta / 2) ** 2;

  const centralAngle = 2 * Math.atan2(
    Math.sqrt(haversine),
    Math.sqrt(1 - haversine)
  );

  return earthRadiusKm * centralAngle;
}

function parseSsnEvent(item) {
  const title = normalizeSsnText(item.querySelector("title")?.textContent);
  const description = normalizeSsnText(item.querySelector("description")?.textContent);
  const combined = `${title} | ${description}`;

  // Formato usado por el listado del SSN: magnitud, fecha/hora, región epicentral.
  const compact = firstSsnMatch(title, [
    /^\s*(\d+(?:\.\d+)?)\s*,\s*(\d{4}-\d{2}-\d{2})\s+(\d{1,2}:\d{2}:\d{2})\s*,\s*(.+?)(?::\s*-?\d+(?:\.\d+)?°?\s*,|$)/i,
  ]);

  let magnitude = compact?.[1] || null;
  let dateTime = compact
    ? { date: compact[2], time: compact[3].padStart(8, "0") }
    : parseSsnDateTime(combined);
  let location = compact?.[4]?.trim() || null;

  if (!magnitude) {
    const magnitudeMatch = firstSsnMatch(combined, [
      /magnitud\s*(?::|de)?\s*(\d+(?:\.\d+)?)/i,
      /(?:^|[\s|(])M\s*(\d+(?:\.\d+)?)(?=\s|,|\)|$)/i,
      /^\s*(\d+(?:\.\d+)?)\s*,/,
    ]);
    magnitude = magnitudeMatch?.[1] || null;
  }

  if (!location) {
    const locationMatch = firstSsnMatch(combined, [
      /regi[oó]n epicentral\s*:\s*(.+?)(?=\s+(?:fecha(?: y hora)?|latitud|longitud|profundidad)\s*:|\s*\||$)/i,
      /epicentro\s*:\s*(.+?)(?=\s+(?:fecha(?: y hora)?|latitud|longitud|profundidad)\s*:|\s*\||$)/i,
      /loc(?:alizaci[oó]n)?\s*:\s*(.+?)(?=\s+(?:fecha(?: y hora)?|latitud|longitud|profundidad)\s*:|\s*\||$)/i,
    ]);
    location = locationMatch?.[1]?.trim() || null;
  }

  // Último recurso: limpia del título la magnitud y la fecha para conservar la región legible.
  if (!location && title) {
    location = title
      .replace(/^\s*(?:M\s*)?\d+(?:\.\d+)?\s*[,|-]?\s*/i, "")
      .replace(/\d{4}-\d{2}-\d{2}\s+\d{1,2}:\d{2}:\d{2}\s*[,|-]?\s*/i, "")
      .replace(/:\s*-?\d+(?:\.\d+)?°?\s*,.*$/, "")
      .trim();
  }

  const coordinates = parseSsnCoordinates(item, combined);
  const distanceKm = coordinates
    ? calculateSsnDistanceKm(coordinates.latitude, coordinates.longitude)
    : null;

  return {
    magnitude,
    dateTime,
    location: location || "No disponible",
    latitude: coordinates?.latitude ?? null,
    longitude: coordinates?.longitude ?? null,
    distanceKm,
  };
}

function getSsnEventTimestamp(event) {
  if (!event?.dateTime?.date || !event?.dateTime?.time) return 0;

  const timestamp = Date.parse(`${event.dateTime.date}T${event.dateTime.time}`);
  return Number.isFinite(timestamp) ? timestamp : 0;
}

function isRelevantSsnEvent(event) {
  const magnitude = Number(event?.magnitude);
  const distanceKm = Number(event?.distanceKm);

  if (!Number.isFinite(magnitude) || !Number.isFinite(distanceKm)) {
    return false;
  }

  if (distanceKm > SSN_MAX_DISTANCE_KM) {
    return false;
  }

  if (distanceKm <= SSN_NEAR_DISTANCE_KM) {
    return magnitude >= SSN_NEAR_MIN_MAGNITUDE;
  }

  if (distanceKm <= SSN_MID_DISTANCE_KM) {
    return magnitude >= SSN_MID_MIN_MAGNITUDE;
  }

  return magnitude >= SSN_FAR_MIN_MAGNITUDE;
}

function renderSsnEvent(event, sourceMode = "live") {
  setSsnBadge(event.magnitude ? `M ${event.magnitude}` : "EVENTO", "live");
  setText("ssnEventDate", formatSsnDateTime(event.dateTime));
  setText("ssnEventMagnitude", event.magnitude ? `M ${event.magnitude}` : "No disponible");
  setText("ssnEventLocation", event.location);

  const roundedDistance = event.distanceKm === null ? null : Math.round(event.distanceKm);
  const distanceText = roundedDistance === null
    ? ""
    : ` · aprox. ${roundedDistance} km de Manzanillo`;

  const sourceText = sourceMode === "remembered"
    ? "Último evento relevante guardado; el SSN se reintentará automáticamente"
    : "Último evento relevante confirmado por el SSN";

  setText(
    "ssnEventStatus",
    `${sourceText} · criterio por distancia hasta ${SSN_MAX_DISTANCE_KM} km${distanceText} · actualización cada 5 min.`
  );
}

function renderSsnError(error) {
  setSsnBadge("SIN DATOS", "error");
  setText("ssnEventDate", "No disponible");
  setText("ssnEventMagnitude", "--");
  setText("ssnEventLocation", "No disponible");
  setText("ssnEventStatus", "No fue posible consultar el SSN. Se reintentará automáticamente.");
  console.warn("No se pudo actualizar el último evento sísmico del SSN:", error);
}

async function updateLatestSsnEvent() {
  try {
    const response = await fetch(SSN_FEED_PROXY_URL, {
      cache: "no-store",
      headers: { Accept: "application/rss+xml, application/xml, text/xml" },
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const xmlText = await response.text();
    const xml = new DOMParser().parseFromString(xmlText, "application/xml");

    if (xml.querySelector("parsererror")) {
      throw new Error("El proxy no devolvió XML válido");
    }

    const items = [...xml.querySelectorAll("item")];
    if (items.length === 0) {
      throw new Error("El RSS del SSN no contiene eventos");
    }

    const latestNearbyEvent = items
      .map(parseSsnEvent)
      .filter(isRelevantSsnEvent)
      .sort((a, b) => getSsnEventTimestamp(b) - getSsnEventTimestamp(a))[0];

    if (!latestNearbyEvent) {
      throw new Error("No se encontró un evento sísmico relevante en la respuesta del SSN");
    }

    const sourceMode = response.headers.get("X-SAS-FIE-SSN-Mode") || "live";
    renderSsnEvent(latestNearbyEvent, sourceMode);
  } catch (error) {
    renderSsnError(error);
  }
}

console.info("SAS-FIE UI v2026.08.18-3 cargado");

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

async function loadDeviceSnapshot() {
  try {
    const response = await fetch(DEVICES_API_URL, {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "Accept": "application/json" },
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const data = await response.json();
    const devices = Array.isArray(data.devices) ? data.devices : [];

    devices.forEach((device) => {
      const code = String(device.device_code || "").toUpperCase();
      if (!ZONES.includes(code)) return;

      // Si MQTT ya reportó este nodo, el dato en vivo siempre tiene prioridad
      // sobre el snapshot persistido en MariaDB.
      if (!mqttSeenZones.has(code)) {
        setNodeStatus(code, device.is_online ? "online" : "offline", false);
      }

      if (code === "S0") {
        const timeoutMs = Number(device.heartbeat_timeout_ms);
        const heartbeatLabel = Number.isFinite(timeoutMs)
          ? `${Math.max(0.1, timeoutMs / 1000)} s`
          : "--";

        setText("s0HeartbeatMetric", heartbeatLabel);
        setText(
          "s0RssiMetric",
          device.rssi_dbm === null || device.rssi_dbm === undefined
            ? "-- dBm"
            : `${device.rssi_dbm} dBm`
        );
        setText(
          "s0LatencyMetric",
          device.latency_ms === null || device.latency_ms === undefined
            ? "-- ms"
            : `${device.latency_ms} ms`
        );
      }
    });

    updateLastUpdate();
    updateAlarmSummary();
    console.info(`Snapshot MariaDB cargado: ${devices.length} dispositivos.`);
  } catch (error) {
    // La telemetría MQTT debe seguir funcionando aunque MariaDB esté temporalmente fuera.
    console.warn("No fue posible cargar el snapshot de dispositivos desde MariaDB:", error);
  }
}

function showSensorOfflineToast(nodeId) {
  const container = document.getElementById("toastContainer");
  if (!container) return;

  // Evita duplicar simultáneamente la misma alerta.
  const existing = container.querySelector(`[data-node-id="${nodeId}"]`);
  if (existing) {
    clearTimeout(Number(existing.dataset.timerId || 0));
    existing.remove();
  }

  const toast = document.createElement("div");
  toast.className = "system-toast system-toast-error";
  toast.dataset.nodeId = nodeId;
  toast.setAttribute("role", "alert");

  const icon = document.createElement("span");
  icon.className = "system-toast-icon";
  icon.setAttribute("aria-hidden", "true");
  icon.textContent = "!";

  const content = document.createElement("div");
  content.className = "system-toast-content";

  const title = document.createElement("strong");
  title.textContent = "Dispositivo fuera de línea";

  const message = document.createElement("span");
  message.textContent = `${NODE_NAMES[nodeId] || nodeId} dejó de responder.`;

  content.append(title, message);

  const closeButton = document.createElement("button");
  closeButton.className = "system-toast-close";
  closeButton.type = "button";
  closeButton.setAttribute("aria-label", "Cerrar alerta");
  closeButton.textContent = "×";

  const removeToast = () => {
    toast.classList.add("is-leaving");
    window.setTimeout(() => toast.remove(), 180);
  };

  closeButton.addEventListener("click", removeToast);
  toast.append(icon, content, closeButton);
  container.prepend(toast);

  // Permite mostrar simultáneamente una alerta por cada nodo del sistema
  // (A1-A8 + S0). Esto evita perder A1-A4 cuando todos expiran a la vez.
  [...container.querySelectorAll(".system-toast")]
    .slice(ZONES.length)
    .forEach((item) => item.remove());

  const timerId = window.setTimeout(removeToast, 6500);
  toast.dataset.timerId = String(timerId);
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
  const previousStatus = nodeStatuses.get(nodeId) ?? null;
  const isOnline = status === "online";
  const label = isOnline ? "ONLINE" : "OFFLINE";
  const statusClass = isOnline ? "ok" : "err";

  // El toast solo aparece ante una caída real, nunca por el OFFLINE inicial.
  if (previousStatus === "online" && status === "offline") {
    showSensorOfflineToast(nodeId);
  }

  nodeStatuses.set(nodeId, status);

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
  const statusClass = status === "online" ? "sensor-active" : "err";

  ["s0PanelStatus", "s0TooltipStatus", "s0SummaryStatus"].forEach((elementId) => {
    const element = document.getElementById(elementId);
    if (!element) return;

    element.textContent = label;
    element.classList.remove("ok", "sensor-active", "err");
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

  // Los comandos Web -> hardware viajan bajo alarma_sismica/comando/...
  // La página principal está suscrita al wildcard,
  // pero no debe tratarlos como heartbeat.
  if (parts[1] === "comando") {
    console.debug(
      `Comando MQTT observado: ${topic} = ${value}`
    );

    return;
  }

  // Tópicos existentes: alarma_sismica/A1 ... A8, S0 y todos.
  const target = parts[1];

  if (target === "todos") {
    ZONES.forEach((zone) => mqttSeenZones.add(zone));
    const status = setAllNodes(value);
    console.log(`Todos los nodos: ${status} (valor recibido: ${value || "vacío"})`);
    return;
  }

  if (ZONES.includes(target)) {
    mqttSeenZones.add(target);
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

function openCenteredWindow(url, name, preferredWidth, preferredHeight) {
  const availableWidth = window.screen?.availWidth || preferredWidth;
  const availableHeight = window.screen?.availHeight || preferredHeight;

  const width = Math.min(preferredWidth, Math.max(480, availableWidth - 40));
  const height = Math.min(preferredHeight, Math.max(420, availableHeight - 40));

  // Centra respecto a la ventana del navegador actual. Esto funciona mejor
  // que usar únicamente screen.width cuando hay más de un monitor.
  const browserLeft = Number.isFinite(window.screenX)
    ? window.screenX
    : (window.screenLeft || 0);
  const browserTop = Number.isFinite(window.screenY)
    ? window.screenY
    : (window.screenTop || 0);

  const browserWidth = window.outerWidth || availableWidth;
  const browserHeight = window.outerHeight || availableHeight;

  const left = Math.max(
    0,
    Math.round(browserLeft + (browserWidth - width) / 2)
  );
  const top = Math.max(
    0,
    Math.round(browserTop + (browserHeight - height) / 2)
  );

  const popup = window.open(
    url,
    name,
    [
      `width=${Math.round(width)}`,
      `height=${Math.round(height)}`,
      `left=${left}`,
      `top=${top}`,
      "resizable=yes",
      "scrollbars=yes"
    ].join(",")
  );

  popup?.focus();
  return popup;
}

function openVibrationsWindow() {
  openCenteredWindow(
    "vibrations.html?v=20260901-1",
    "VibrationsWindow",
    980,
    720
  );
}

function openAlarmControlWindow(nodeId) {
  openCenteredWindow(
    `alarm-control.html?node=${encodeURIComponent(nodeId)}&v=20260901-1`,
    `AlarmControl_${nodeId}`,
    620,
    560
  );
}

function openNodeControl(nodeId) {
  if (nodeId === "S0") {
    openVibrationsWindow();
    return;
  }

  if (ALARM_ZONES.includes(nodeId)) {
    openAlarmControlWindow(nodeId);
  }
}

function bindSecureNodeAccess() {
  ZONES.forEach((nodeId) => {
    const node = document.getElementById(nodeId);
    if (!node) return;

    node.addEventListener("dblclick", (event) => {
      event.preventDefault();
      openNodeControl(nodeId);
    });

    // Alternativa accesible por teclado.
    node.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        openNodeControl(nodeId);
      }
    });
  });
}

function updateSessionUser(session = window.SasFieAuth?.getSession?.() || null) {
  const userName = document.getElementById("sessionUserName");
  const logoutButton = document.getElementById("sessionLogoutButton");
  const sessionUser = document.getElementById("sessionUser");

  if (!userName || !logoutButton || !sessionUser) return;

  if (session?.user) {
    userName.textContent = session.user.displayName || session.user.username;
    logoutButton.hidden = false;
    sessionUser.classList.add("authenticated");
  } else {
    userName.textContent = "Sin sesión";
    logoutButton.hidden = true;
    sessionUser.classList.remove("authenticated");
  }
}

function initializeSessionUi() {
  updateSessionUser();

  window.addEventListener("sasfie:auth-ready", (event) => {
    updateSessionUser(event.detail?.session || null);
  });

  window.addEventListener("sasfie:auth-changed", (event) => {
    updateSessionUser(event.detail?.session || null);
  });

  const logoutButton = document.getElementById("sessionLogoutButton");
  logoutButton?.addEventListener("click", async () => {
    await window.SasFieAuth?.logout?.("manual");
  });
}

// Estado seguro de arranque: ningún mensaje recibido = todo OFFLINE.
bindSecureNodeAccess();
initializeSessionUi();
initializeAllNodesOffline();
updateSessionUptime();
setInterval(updateSessionUptime, 1000);
void loadDeviceSnapshot();
connectMqtt();

// La consulta al SSN es independiente del MQTT: si falla, el monitoreo local sigue funcionando.
updateLatestSsnEvent();
setInterval(updateLatestSsnEvent, SSN_REFRESH_INTERVAL_MS);
