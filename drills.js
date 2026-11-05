(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const dialog = $("drillDialog");
  const codes = Array.from({ length: 8 }, (_, i) => `A${i + 1}`);
  const names = ["Centro de Cómputo", "Dirección", "Cubículos", "Lab. Instrumentación", "Cómputo Alterno", "Lab. Electrónica", "FIE planta alta", "FIE planta baja"];
  const statuses = { PLANNED: "Planeado", STARTING: "Enviando activación", IN_PROGRESS: "En ejecución", STOPPING: "Apagado pendiente", COMPLETED: "Finalizado", CANCELLED: "Cancelado", FAILED: "Finalizado con incidencias" };
  let snapshot = null;
  let busy = false;
  let polling = false;
  let soundId = null;
  let soundWanted = false;
  let soundDeadline;
  let clockOffset = 0;
  let lastSnapshotAt = 0;
  let generation = 0;
  let pollFailed = false;

  function message(value = "") {
    $("drillError").textContent = value;
    $("drillError").hidden = !value;
  }
  function selectedCodes() {
    return document.querySelector('[name="drillScope"]:checked').value === "all"
      ? codes : [...document.querySelectorAll('[name="drillNode"]:checked')].map((input) => input.value);
  }
  function renderSelection() {
    const all = document.querySelector('[name="drillScope"]:checked').value === "all";
    document.querySelectorAll('[name="drillNode"]').forEach((input) => { input.disabled = all; if (all) input.checked = true; });
    $("drillNodeSelection").classList.toggle("all-selected", all);
    $("drillSelectionSummary").textContent = `${selectedCodes().length} de 8 alarmas seleccionadas`;
    $("startDrill").disabled = busy || !snapshot?.workerOnline || Date.now() - lastSnapshotAt > 5000 || Boolean(snapshot?.activeDrill) || selectedCodes().length === 0;
  }
  codes.forEach((code, i) => {
    const label = document.createElement("label");
    label.className = "drill-node-option";
    const input = document.createElement("input");
    Object.assign(input, { type: "checkbox", name: "drillNode", value: code, checked: true });
    const text = document.createElement("span");
    const title = document.createElement("strong");
    title.textContent = code;
    const subtitle = document.createElement("small");
    subtitle.textContent = names[i];
    text.append(title, subtitle);
    label.append(input, text);
    $("drillNodeSelection").append(label);
  });
  document.querySelectorAll('[name="drillScope"], [name="drillNode"]').forEach((input) => input.addEventListener("change", () => {
    $("drillConfirmation").checked = false;
    renderSelection();
  }));

  async function request(method = "GET", body) {
    const response = await fetch("/api/drills.php", {
      method, credentials: "same-origin", cache: "no-store",
      headers: { Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(10000),
    });
    let data;
    try { data = await response.json(); } catch { throw new Error("El servidor no devolvió una respuesta válida."); }
    if (!response.ok) {
      if (response.status === 401) await window.SasFieAuth.logout("expired", { notifyServer: false });
      throw new Error(data.error || "No fue posible consultar los simulacros.");
    }
    return data;
  }
  function accept(data) {
    snapshot = data;
    lastSnapshotAt = Date.now();
    clockOffset = Number(data.serverNowMs) - Date.now();
    render();
  }
  function silence() {
    clearTimeout(soundDeadline);
    window.SasFieSound.stop();
    soundId = null;
  }
  function renderSound() {
    const active = snapshot?.activeDrill;
    const remaining = Number(active?.stops_at_ms) - (Date.now() + clockOffset);
    if (!soundWanted || !active || !["STARTING", "IN_PROGRESS"].includes(active.status) || remaining <= 0 || !snapshot.workerOnline) {
      silence();
      return;
    }
    if (active.started_at && soundId !== active.id && window.SasFieSound.start()) {
      soundId = active.id;
      clearTimeout(soundDeadline);
      soundDeadline = setTimeout(silence, Math.max(0, remaining));
    }
  }
  function render() {
    const active = snapshot?.activeDrill;
    const online = snapshot?.workerOnline;
    $("drillWorkerStatus").textContent = online ? "Servicio de simulacros conectado" : "Servicio desconectado · no se pueden iniciar simulacros";
    $("drillWorkerStatus").classList.toggle("is-offline", !online);
    $("activeDrillPanel").hidden = !active;
    $("drillIndicator").hidden = !active;
    $("drillFields").disabled = busy || Boolean(active);
    if (active) {
      $("activeDrillTitle").textContent = active.name;
      $("activeDrillStatus").textContent = `${statuses[active.status] || active.status} · ${active.administrator_name}${!online ? " · sin conexión con el servicio; el apagado no está confirmado" : ""}`;
      $("stopDrill").disabled = busy;
      $("stopDrill").textContent = active.status === "STOPPING" ? "Reiterar solicitud de apagado" : "Detener todas las alarmas del simulacro";
      $("activeDrillTargets").replaceChildren(...active.targets.map((target) => {
        const card = document.createElement("div");
        const title = document.createElement("strong");
        title.textContent = target.code;
        const detail = document.createElement("span");
        detail.textContent = active.status === "STOPPING"
          ? (target.stop_status === "SENT" ? "Apagado enviado" : "Apagado pendiente")
          : (target.start_status === "SENT" ? "Activación enviada" : target.start_status === "FAILED" ? "Error al enviar" : "En espera");
        card.className = target.last_error ? "has-error" : "";
        card.append(title, detail);
        if (target.last_error) { const error = document.createElement("small"); error.textContent = target.last_error; card.append(error); }
        return card;
      }));
    }
    renderSelection();
    renderSound();
    renderCountdown();
    renderHistory();
  }
  function renderCountdown() {
    const active = snapshot?.activeDrill;
    if (!active) return;
    const remaining = Math.max(0, Math.ceil((Number(active.stops_at_ms) - Date.now() - clockOffset) / 1000));
    $("drillCountdown").textContent = active.status === "STOPPING" ? "Deteniendo…" : !active.stops_at_ms ? "Preparando…" : remaining > 0 ? `${remaining} s` : "Solicitando apagado…";
    if (Date.now() - lastSnapshotAt > 5000) {
      silence();
      $("drillWorkerStatus").textContent = "Sin actualización del servidor · vuelve a comprobar el estado";
      $("startDrill").disabled = true;
    }
  }
  function renderHistory() {
    const records = snapshot?.drills || [];
    $("drillHistory").replaceChildren();
    if (!records.length) { $("drillHistory").textContent = "Todavía no hay simulacros registrados."; return; }
    records.forEach((drill) => {
      const item = document.createElement("article");
      item.className = "drill-history-item";
      const title = document.createElement("strong"); title.textContent = drill.name;
      const status = document.createElement("span"); status.textContent = statuses[drill.status] || drill.status;
      const detail = document.createElement("small");
      detail.textContent = `${drill.administrator_name} · ${drill.started_at || "Sin iniciar"} · ${drill.duration_seconds} s · ${drill.targets.map((t) => t.code).join(", ") || "Sin selección registrada"}`;
      item.append(title, status, detail);
      $("drillHistory").append(item);
    });
  }
  async function poll() {
    if (polling || busy || !window.SasFieAuth.isAuthenticated()) return;
    polling = true;
    const currentGeneration = generation;
    try { const data = await request(); if (currentGeneration === generation) { accept(data); if (pollFailed) message(); pollFailed = false; } }
    catch (error) { if (currentGeneration === generation) { pollFailed = true; message(error.message); silence(); $("startDrill").disabled = true; } }
    finally { polling = false; }
  }
  function authChanged() {
    const user = window.SasFieAuth.getUser();
    $("drillLoginGate").hidden = Boolean(user);
    $("drillContent").hidden = !user;
    $("drillOperator").textContent = user ? `Operador: ${user.displayName}` : "";
    if (!user) { generation++; silence(); snapshot = null; soundWanted = false; $("drillIndicator").hidden = true; }
    else void poll();
  }
  function open(nodeId) {
    if (nodeId && codes.includes(nodeId) && !snapshot?.activeDrill) {
      document.querySelector('[name="drillScope"][value="selected"]').checked = true;
      document.querySelectorAll('[name="drillNode"]').forEach((input) => { input.checked = input.value === nodeId; });
      $("drillConfirmation").checked = false;
    }
    message();
    if (!dialog.open) dialog.showModal();
    authChanged();
    renderSelection();
  }
  $("openDrills").addEventListener("click", () => open());
  $("closeDrills").addEventListener("click", () => dialog.close());
  window.addEventListener("sasfie:open-drills", (event) => open(event.detail?.nodeId));
  $("drillLoginForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = event.currentTarget.querySelector("button");
    const form = event.currentTarget;
    button.disabled = true;
    try { await window.SasFieAuth.login(form.elements.username.value, form.elements.password.value); form.elements.password.value = ""; message(); authChanged(); }
    catch (error) { message(error.message); }
    finally { button.disabled = false; }
  });
  $("drillForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (busy || !snapshot?.workerOnline || snapshot.activeDrill || !$("drillForm").reportValidity()) return;
    const payload = { name: $("drillName").value.trim(), durationSeconds: Number($("drillDuration").value), deviceCodes: selectedCodes() };
    soundWanted = $("drillLocalSound").checked;
    busy = true;
    generation++;
    render();
    message();
    try {
      if (soundWanted) await window.SasFieSound.prepare();
      accept(await request("POST", payload));
      $("drillConfirmation").checked = false;
    } catch (error) { message(error.message); silence(); }
    finally { busy = false; if (snapshot) render(); }
  });
  $("stopDrill").addEventListener("click", async () => {
    if (!snapshot?.activeDrill || busy) return;
    busy = true;
    generation++;
    silence();
    soundWanted = false;
    render();
    try { accept(await request("PATCH", { id: snapshot.activeDrill.id, action: "stop" })); message(); }
    catch (error) { message(`No se pudo confirmar la solicitud de apagado: ${error.message} Reintenta. El límite del servidor sigue vigente.`); }
    finally { busy = false; render(); }
  });
  $("muteDrill").addEventListener("click", () => { soundWanted = false; silence(); });
  $("listenDrill").addEventListener("click", async () => {
    try { await window.SasFieSound.prepare(); soundWanted = true; renderSound(); }
    catch (error) { message(error.message); }
  });
  window.addEventListener("sasfie:auth-ready", authChanged);
  window.addEventListener("sasfie:auth-changed", authChanged);
  setInterval(() => { if (dialog.open || snapshot?.activeDrill) void poll(); renderCountdown(); }, 1000);
  authChanged();
  renderSelection();
  const initialNode = new URLSearchParams(location.search).get("drillNode");
  if (initialNode) open(initialNode);
})();
