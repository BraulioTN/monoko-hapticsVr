const socket = window.monokoIo();
const room = document.querySelector("#room");
const status = document.querySelector("#status");
const intensity = document.querySelector("#intensity");
const duration = document.querySelector("#duration");
const hapticPattern = document.querySelector("#haptic-pattern");
const hapticRhythm = document.querySelector("#haptic-rhythm");
const locked = { left: false, right: false };
const axisActive = { left: false, right: false };
let handsLinked = false;
let padsSuppressed = false;
const maxCap = document.querySelector("#max-cap");
const dualMode = document.querySelector("#dual-mode");
const fadeDuration = document.querySelector("#fade-duration");
const liveReadout = { left: document.querySelector("#live-left"), right: document.querySelector("#live-right") };
const handState = {
  left: { level: 0, active: false, pattern: "constant" },
  right: { level: 0, active: false, pattern: "constant" }
};
let fadeTimer = null;
let fadeRunning = false;
let escalationTimer = null;
let escalationLevel = 0;
document.querySelector("#amount").textContent = intensity.value + "%";
intensity.addEventListener("input", () => { document.querySelector("#amount").textContent = intensity.value + "%"; });
document.querySelector("#max-cap-value").textContent = `${maxCap.value}%`;
maxCap.addEventListener("input", () => {
  document.querySelector("#max-cap-value").textContent = `${maxCap.value}%`;
  for (const hand of ["left", "right"]) {
    const state = handState[hand];
    if (state.active && state.level > Number(maxCap.value) / 100) {
      emitHaptic(hand, "adjust", Number(maxCap.value) / 100, Number(hapticRhythm.value), hapticPattern.value);
    }
  }
});
socket.on("connect", () => { socket.emit("join", room.value.trim()); status.textContent = "Conectado. Esperando al Quest…"; });
socket.on("disconnect", () => { status.textContent = "Conexión perdida con el servidor."; });
socket.on("peer-status", (peer) => { if (peer.role === "quest") status.textContent = peer.connected ? "Quest conectado. Listo para probar." : "Quest desconectado."; });
room.addEventListener("change", () => socket.emit("join", room.value.trim()));

function clampIntensity(value) {
  return Math.max(0, Math.min(Number(maxCap.value) / 100, Number(value) || 0));
}
function refreshHandReadout(hand) {
  const label = document.querySelector(`.role-select[data-hand="${hand}"]`).value;
  const state = handState[hand];
  liveReadout[hand].textContent = state.active
    ? `${label}: ${Math.round(state.level * 100)}% · ${state.pattern}${locked[hand] ? " · fijado" : ""}`
    : `${label}: inactivo`;
}
function stopAutomation() {
  clearInterval(fadeTimer);
  clearInterval(escalationTimer);
  fadeTimer = null;
  fadeRunning = false;
  escalationTimer = null;
  document.querySelector("#escalate-btn").setAttribute("aria-pressed", "false");
}
function emitHaptic(hand, action, rawIntensity, rhythm, pattern) {
  if (!socket.connected) { status.textContent = "Sin conexión con el servidor."; return; }
  const mode = dualMode.value;
  const targetHand = hand === "both" || mode === "clone" || mode === "offset" || handsLinked ? "both" : hand;
  const safeIntensity = action === "stop" ? 0 : clampIntensity(rawIntensity);
  const selectedPattern = pattern;
  const targetHands = targetHand === "both" ? ["left", "right"] : [targetHand];
  for (const side of targetHands) {
    handState[side].active = action !== "stop";
    handState[side].level = safeIntensity;
    handState[side].pattern = selectedPattern;
    refreshHandReadout(side);
  }
  if (mode === "offset" && action !== "stop") {
    const baseRhythm = Math.max(250, Math.min(1500, Number(rhythm) || 600));
    socket.emit("haptic", { action, hand: "left", intensity: safeIntensity, duration: Number(duration.value), pattern: selectedPattern, rhythm: baseRhythm });
    socket.emit("haptic", { action, hand: "right", intensity: safeIntensity, duration: Number(duration.value), pattern: selectedPattern, rhythm: Math.min(1500, Math.round(baseRhythm * 1.25)) });
  } else {
    socket.emit("haptic", {
      action, hand: targetHand,
      intensity: safeIntensity,
      duration: Number(duration.value),
      pattern: selectedPattern,
      rhythm: Number(rhythm)
    });
  }
  status.textContent = action === "stop" ? `Vibración detenida${targetHand === "both" ? ": ambos mandos" : `: ${targetHand}`}.` : `Vibración activa: ${targetHand === "both" ? "ambos mandos" : targetHand}.`;
}
function send(hand, action) {
  emitHaptic(hand, action, Number(intensity.value) / 100, Number(hapticRhythm.value), hapticPattern.value);
}
function setLock(hand, value) {
  const hands = handsLinked || dualMode.value !== "independent" ? ["left", "right"] : [hand];
  for (const side of hands) {
    locked[side] = value;
    const button = document.querySelector(`.lock-button[data-hand="${side}"]`);
    button.setAttribute("aria-pressed", String(value));
    button.textContent = value ? "Fijado" : "Fijar";
  }
  send(hands.length === 2 ? "both" : hand, value ? "start" : "stop");
}
document.querySelectorAll(".hold-button").forEach((button) => {
  const hand = button.dataset.hand;
  let holding = false;
  const begin = (event) => { if (holding || locked[hand]) return; holding = true; event.preventDefault(); send(hand, "start"); };
  const end = () => { if (!holding) return; holding = false; if (!locked[hand]) send(hand, "stop"); };
  button.addEventListener("pointerdown", begin);
  window.addEventListener("pointerup", end);
  window.addEventListener("pointercancel", end);
  button.addEventListener("pointerleave", end);
  button.addEventListener("keydown", (event) => { if ([" ", "Enter"].includes(event.key) && !event.repeat) begin(event); });
  button.addEventListener("keyup", (event) => { if ([" ", "Enter"].includes(event.key)) end(); });
  window.addEventListener("blur", end);
});
document.querySelectorAll(".lock-button").forEach((button) => button.addEventListener("click", () => setLock(button.dataset.hand, !locked[button.dataset.hand])));
document.querySelector("#link-hands").addEventListener("click", (event) => {
  handsLinked = !handsLinked;
  dualMode.value = handsLinked ? "clone" : "independent";
  event.currentTarget.setAttribute("aria-pressed", String(handsLinked));
  if (handsLinked) {
    const bothLocked = locked.left || locked.right;
    locked.left = locked.right = bothLocked;
    document.querySelectorAll(".lock-button").forEach((button) => {
      button.setAttribute("aria-pressed", String(bothLocked));
      button.textContent = bothLocked ? "Fijado" : "Fijar";
    });
    if (bothLocked) send("both", "start");
  }
  status.textContent = handsLinked ? "L+R vinculados: el mismo gesto controla ambos." : "Mandos independientes.";
});
document.querySelector("#stop-all").addEventListener("click", () => {
  stopAutomation();
  padsSuppressed = true;
  locked.left = locked.right = false;
  document.querySelectorAll(".lock-button").forEach((button) => { button.setAttribute("aria-pressed", "false"); button.textContent = "Fijar"; });
  document.querySelectorAll(".haptic-axis").forEach((pad) => { axisActive[pad.dataset.hand] = false; pad.classList.remove("is-active"); });
  emitHaptic("both", "stop", 0, Number(hapticRhythm.value), hapticPattern.value);
});
document.querySelectorAll(".preset").forEach((button) => button.addEventListener("click", () => {
  hapticPattern.value = button.dataset.pattern;
  hapticRhythm.value = button.dataset.rhythm;
  intensity.value = button.dataset.intensity;
  document.querySelector("#amount").textContent = `${intensity.value}%`;
  const activeHands = ["left", "right"].filter((hand) => locked[hand] || axisActive[hand]);
  for (const hand of activeHands) emitHaptic(hand, "adjust", Number(intensity.value) / 100, Number(hapticRhythm.value), hapticPattern.value);
  status.textContent = `${button.textContent} listo${activeHands.length ? "; patrón actualizado" : ""}.`;
}));
dualMode.addEventListener("change", () => {
  handsLinked = dualMode.value === "clone";
  document.querySelector("#link-hands").setAttribute("aria-pressed", String(handsLinked));
  if (dualMode.value !== "independent" && (locked.left || locked.right || axisActive.left || axisActive.right)) {
    emitHaptic("both", "start", Number(intensity.value) / 100, Number(hapticRhythm.value), hapticPattern.value);
  }
  status.textContent = dualMode.value === "independent" ? "Mandos independientes." : dualMode.value === "clone" ? "Modo clon: ambos mandos reciben el mismo control." : "Modo desfase: cada mando conserva el patrón con un ritmo distinto.";
});
document.querySelectorAll(".role-select").forEach((select) => select.addEventListener("change", () => refreshHandReadout(select.dataset.hand)));

document.querySelector("#soft-stop").addEventListener("click", () => {
  stopAutomation();
  const totalMs = Number(fadeDuration.value);
  const starts = { left: handState.left.active ? handState.left.level : 0, right: handState.right.active ? handState.right.level : 0 };
  if (!totalMs || (!starts.left && !starts.right)) {
    document.querySelector("#stop-all").click();
    return;
  }
  const steps = Math.max(4, Math.round(totalMs / 150));
  let step = 0;
  fadeRunning = true;
  padsSuppressed = true;
  axisActive.left = axisActive.right = false;
  document.querySelectorAll(".haptic-axis").forEach((pad) => {
    pad.classList.remove("is-active");
    const knob = pad.querySelector(".haptic-axis-knob");
    knob.style.left = "50%";
    knob.style.top = "50%";
  });
  status.textContent = "Apagado suave en curso…";
  fadeTimer = setInterval(() => {
    step += 1;
    const factor = Math.max(0, 1 - step / steps);
    for (const hand of ["left", "right"]) {
      if (!starts[hand]) continue;
      emitHaptic(hand, factor ? "adjust" : "stop", starts[hand] * factor, Number(hapticRhythm.value), hapticPattern.value);
    }
    if (step >= steps) {
      clearInterval(fadeTimer);
      fadeTimer = null;
      locked.left = locked.right = false;
      document.querySelectorAll(".lock-button").forEach((button) => { button.setAttribute("aria-pressed", "false"); button.textContent = "Fijar"; });
      emitHaptic("both", "stop", 0, Number(hapticRhythm.value), hapticPattern.value);
      status.textContent = "Apagado suave completado.";
    }
  }, 150);
});

document.querySelector("#escalate-btn").addEventListener("click", (event) => {
  if (escalationTimer) {
    clearInterval(escalationTimer);
    escalationTimer = null;
    event.currentTarget.setAttribute("aria-pressed", "false");
    status.textContent = "Escalada pausada; vibración actual mantenida.";
    return;
  }
  stopAutomation();
  escalationLevel = Math.max(0.15, Math.min(Number(intensity.value) / 100, Number(maxCap.value) / 100));
  locked.left = locked.right = true;
  document.querySelectorAll(".lock-button").forEach((button) => { button.setAttribute("aria-pressed", "true"); button.textContent = "Fijado"; });
  emitHaptic("both", "start", escalationLevel, Number(hapticRhythm.value), hapticPattern.value);
  event.currentTarget.setAttribute("aria-pressed", "true");
  status.textContent = "Escalada suave activa; pulsa de nuevo para pausarla.";
  escalationTimer = setInterval(() => {
    escalationLevel = Math.min(Number(maxCap.value) / 100, escalationLevel + 0.04);
    emitHaptic("both", "adjust", escalationLevel, Number(hapticRhythm.value), hapticPattern.value);
    if (escalationLevel >= Number(maxCap.value) / 100) {
      clearInterval(escalationTimer);
      escalationTimer = null;
      document.querySelector("#escalate-btn").setAttribute("aria-pressed", "false");
      status.textContent = `Escalada llegó al tope de ${maxCap.value}%; vibración fijada.`;
    }
  }, 1200);
});
window.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !(event.target && ["INPUT", "SELECT", "TEXTAREA"].includes(event.target.tagName))) {
    event.preventDefault();
    document.querySelector("#stop-all").click();
  }
});

const lovenseButton = document.querySelector("#lovense-link");
const lovenseStatus = document.querySelector("#lovense-status");
const lovenseQr = document.querySelector("#lovense-qr");
const lovensePosition = document.querySelector("#lovense-position");
const lovenseDelay = document.querySelector("#lovense-delay");
let lovenseSocket = null;
let lovenseToyId = null;
let lastRemoteAction = "";
let lastRemoteAt = 0;
let stopDebounceTimer = null;
const motionBuffer = [];
function getMotionTuning() {
  const windowMs = Math.max(400, Number(lovenseDelay?.value) || 1100);
  return { windowMs, cooldownMs: Math.round(windowMs * 0.58) };
}
socket.on("solace-motion", (data) => {
  if (!lovenseSocket?.connected || !lovenseToyId) {
    if (lovenseStatus.textContent !== "Sin enlace Lovense activo; el movimiento del Quest no se envió.") {
      lovenseStatus.textContent = "Sin enlace Lovense activo; el movimiento del Quest no se envió.";
    }
    return;
  }
  if (!data.active) {
    motionBuffer.length = 0;
    clearTimeout(stopDebounceTimer);
    stopDebounceTimer = null;
    if (lastRemoteAction !== "Stop") {
      lovenseSocket.emit("basicapi_send_toy_command_ts", { command: "Function", action: "Stop", timeSec: 0, toy: lovenseToyId, apiVer: 1 });
      lovenseStatus.textContent = "Gatillo suelto: movimiento detenido.";
    }
    lastRemoteAction = "Stop";
    return;
  }
  const now = performance.now();
  const { windowMs, cooldownMs } = getMotionTuning();
  motionBuffer.push({
    time: now,
    speed: Number.isFinite(Number(data.speed)) ? Math.max(0, Math.min(1, Number(data.speed))) : 0,
    minPos: Number.isFinite(Number(data.minPos)) ? Math.max(0, Math.min(100, Number(data.minPos))) : Number(data.position) || 0,
    maxPos: Number.isFinite(Number(data.maxPos)) ? Math.max(0, Math.min(100, Number(data.maxPos))) : Number(data.position) || 0
  });
  while (motionBuffer.length && now - motionBuffer[0].time > windowMs) motionBuffer.shift();
  let speedTotal = 0;
  let strokeMin = 100;
  let strokeMax = 0;
  for (const sample of motionBuffer) {
    speedTotal += sample.speed;
    strokeMin = Math.min(strokeMin, sample.minPos);
    strokeMax = Math.max(strokeMax, sample.maxPos);
  }
  const speed = motionBuffer.length ? speedTotal / motionBuffer.length : 0;
  if (speed < 0.06) {
    if (!stopDebounceTimer && lastRemoteAction !== "Stop") {
      stopDebounceTimer = setTimeout(() => {
        if (lovenseSocket?.connected && lovenseToyId && lastRemoteAction !== "Stop") {
          lovenseSocket.emit("basicapi_send_toy_command_ts", { command: "Function", action: "Stop", timeSec: 0, toy: lovenseToyId, apiVer: 1 });
          lastRemoteAction = "Stop";
          lovenseStatus.textContent = "Mando quieto: pausa.";
        }
        stopDebounceTimer = null;
      }, 500);
    }
    return;
  }
  clearTimeout(stopDebounceTimer);
  stopDebounceTimer = null;

  strokeMin = Math.max(0, Math.min(70, Math.round(strokeMin)));
  strokeMax = Math.max(30, Math.min(100, Math.round(strokeMax)));
  if (strokeMax - strokeMin < 30) {
    const center = Math.round((strokeMin + strokeMax) / 2);
    strokeMin = Math.max(0, Math.min(70, center - 15));
    strokeMax = strokeMin + 30;
  }
  strokeMin = Math.max(0, Math.min(70, Math.round(strokeMin / 5) * 5));
  strokeMax = Math.max(strokeMin + 30, Math.min(100, Math.round(strokeMax / 5) * 5));
  const thrust = Math.max(1, Math.min(20, Math.round(speed * 20)));
  const action = `Stroke:${strokeMin}-${strokeMax},Thrusting:${thrust}`;
  if (action === lastRemoteAction || now - lastRemoteAt < cooldownMs) return;
  lovenseSocket.emit("basicapi_send_toy_command_ts", {
    command: "Function", action, timeSec: 0, toy: lovenseToyId, apiVer: 1
  });
  lastRemoteAction = action;
  lastRemoteAt = now;
  lovenseStatus.textContent = `Recorrido ${strokeMin}–${strokeMax}% · velocidad ${thrust}/20.`;
});
document.querySelectorAll(".haptic-axis").forEach((pad) => {
  const hand = pad.dataset.hand;
  const knob = pad.querySelector(".haptic-axis-knob");
  const valueLabel = document.querySelector(`.haptic-axis-value[data-hand="${hand}"]`);
  let pointerId = null;
  let lastAxisSendAt = 0;
  const update = (event, action) => {
    if (fadeRunning || padsSuppressed) return;
    const bounds = pad.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width));
    const y = Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height));
    const axisIntensity = clampIntensity(x);
    const rhythm = Math.round(1500 - y * 1250);
    knob.style.left = `${x * 100}%`;
    knob.style.top = `${y * 100}%`;
    valueLabel.textContent = `${Math.round(axisIntensity * 100)}% · ${rhythm <= 550 ? "rápido" : rhythm >= 1100 ? "lento" : "medio"}`;
    const now = performance.now();
    if (action === "adjust" && now - lastAxisSendAt < 120) return;
    if (!socket.connected) { status.textContent = "Sin conexión con el servidor."; return; }
    const targetHand = handsLinked || dualMode.value !== "independent" ? "both" : hand;
    emitHaptic(hand, action, axisIntensity, rhythm, hapticPattern.value);
    lastAxisSendAt = now;
    status.textContent = `Axis ${targetHand}: intensidad ${Math.round(axisIntensity * 100)}%, ritmo ${rhythm} ms.`;
  };
  pad.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    if (fadeRunning) stopAutomation();
    padsSuppressed = false;
    pointerId = event.pointerId;
    axisActive[hand] = true;
    pad.setPointerCapture(pointerId);
    pad.classList.add("is-active");
    const hands = handsLinked || dualMode.value !== "independent" ? ["left", "right"] : [hand];
    for (const side of hands) {
      locked[side] = false;
      const lockButton = document.querySelector(`.lock-button[data-hand="${side}"]`);
      lockButton.setAttribute("aria-pressed", "false");
      lockButton.textContent = "Fijar";
    }
    update(event, "start");
  });
  pad.addEventListener("pointermove", (event) => {
    if (pointerId === event.pointerId) update(event, "adjust");
  });
  const finish = (event) => {
    if (pointerId === null || (event.pointerId !== undefined && event.pointerId !== pointerId)) return;
    pointerId = null;
    axisActive[hand] = false;
    pad.classList.remove("is-active");
    if (fadeRunning) return;
    const targetHand = handsLinked || dualMode.value !== "independent" ? "both" : hand;
    if (!locked[hand] && socket.connected) emitHaptic(hand, "stop", 0, Number(hapticRhythm.value), hapticPattern.value);
    status.textContent = locked[hand] ? `Axis ${targetHand}: vibración fijada.` : `Axis ${targetHand}: vibración detenida.`;
  };
  pad.addEventListener("pointerup", finish);
  pad.addEventListener("pointercancel", finish);
});
lovensePosition?.addEventListener("input", () => { document.querySelector("#lovense-position-value").textContent = `${lovensePosition.value}%`; });
lovenseButton?.addEventListener("click", async () => {
  const uid = document.querySelector("#lovense-uid").value.trim();
  lovenseButton.disabled = true;
  lovenseQr.hidden = true;
  lovenseStatus.textContent = "Solicitando QR a Lovense…";
  try {
    const response = await fetch("/api/lovense/socket-auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || `Error HTTP ${response.status}`);
    const socketInfoResponse = await fetch("https://api.lovense-api.com/api/basicApi/getSocketUrl", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ platform: data.platform, authToken: data.authToken })
    });
    const socketInfo = await socketInfoResponse.json();
    if (!socketInfoResponse.ok || socketInfo.code !== 0 || !socketInfo.data?.socketIoUrl) throw new Error(socketInfo.message || "Lovense socket URL unavailable.");
    lovenseSocket?.disconnect();
    lovenseToyId = null;
    const ackId = `monoko-${Date.now()}`;
    lovenseSocket = window.io(socketInfo.data.socketIoUrl, {
      path: socketInfo.data.socketIoPath,
      transports: ["websocket"],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000
    });
    lovenseSocket.on("basicapi_get_qrcode_tc", (raw) => {
      let result;
      try { result = typeof raw === "string" ? JSON.parse(raw) : raw; } catch { return; }
      if (result?.data?.ackId !== ackId || !result.data.qrcodeUrl) return;
      lovenseQr.src = result.data.qrcodeUrl;
      lovenseQr.hidden = false;
      lovenseStatus.textContent = "Escanea este QR con Lovense Remote. Esperando conexión…";
    });
    lovenseSocket.on("connect", () => {
      lovenseToyId = null;
      lovenseStatus.textContent = "Socket Lovense conectado; comprobando el Solace Pro…";
      lovenseSocket.emit("basicapi_get_qrcode_ts", { ackId });
    });
    lovenseSocket.on("disconnect", (reason) => {
      lovenseToyId = null;
      lastRemoteAction = "";
      motionBuffer.length = 0;
      clearTimeout(stopDebounceTimer);
      stopDebounceTimer = null;
      lovenseStatus.textContent = `Lovense se desconectó (${reason}); intentando reconectar…`;
    });
    lovenseSocket.io.on("reconnect_attempt", (attempt) => {
      lovenseStatus.textContent = `Reconectando con Lovense (intento ${attempt})…`;
    });
    lovenseSocket.on("basicapi_update_app_online_tc", (raw) => {
      let info; try { info = typeof raw === "string" ? JSON.parse(raw) : raw; } catch { return; }
      if (info?.status === 0 && !lovenseToyId) lovenseStatus.textContent = "Socket Lovense activo; esperando que Lovense Remote vuelva a estar en línea…";
    });
    lovenseSocket.on("basicapi_update_device_info_tc", (raw) => {
      let info; try { info = typeof raw === "string" ? JSON.parse(raw) : raw; } catch { return; }
      const toys = Array.isArray(info?.toyList) ? info.toyList : [];
      const toy = toys.find((item) => item.connected && /solace/i.test(`${item.name || ""} ${item.nickname || ""} ${item.toyType || ""}`));
      lovenseToyId = toy?.id || null;
      if (info?.online && toy) lovenseStatus.textContent = `Lovense conectado: ${toy.nickname || toy.name}.`;
      else if (info?.online) lovenseStatus.textContent = "Lovense Remote conectado, pero no se detecta un Solace Pro conectado. Revisa Bluetooth en la app.";
      else { lovenseToyId = null; lovenseStatus.textContent = "Lovense Remote está fuera de línea; se reconectará cuando vuelva a estar disponible."; }
    });
    lovenseSocket.on("connect_error", (error) => { lovenseStatus.textContent = `Socket Lovense: ${error.message}`; });
    lovenseStatus.textContent = "Autorizando conexión segura con Lovense…";
  } catch (error) {
    lovenseQr.removeAttribute("src");
    lovenseStatus.textContent = `No se pudo generar el QR: ${error.message}`;
  } finally {
    lovenseButton.disabled = false;
  }
});

document.querySelector("#lovense-send-position")?.addEventListener("click", async () => {
  if (!lovenseSocket?.connected) { lovenseStatus.textContent = "Conecta Lovense primero."; return; }
  if (!lovenseToyId) { lovenseStatus.textContent = "No se ha detectado el Solace Pro; vuelve a conectar Lovense."; return; }
  const thrust = Math.max(1, Math.min(20, Math.round(Number(lovensePosition.value) * 20 / 100)));
  lovenseSocket.emit("basicapi_send_toy_command_ts", {
    command: "Function", action: `Stroke:10-90,Thrusting:${thrust}`, timeSec: 0,
    toy: lovenseToyId, apiVer: 1
  });
  lovenseStatus.textContent = `Orden Function enviada: Thrusting ${thrust}/20, recorrido 10–90.`;
});

document.querySelector("#lovense-stop")?.addEventListener("click", async () => {
  if (!lovenseSocket?.connected) { lovenseStatus.textContent = "Conecta Lovense primero."; return; }
  if (!lovenseToyId) { lovenseStatus.textContent = "No se ha detectado el Solace Pro; vuelve a conectar Lovense."; return; }
  lovenseSocket.emit("basicapi_send_toy_command_ts", { command: "Function", action: "Stop", timeSec: 0, toy: lovenseToyId, apiVer: 1 });
  lovenseStatus.textContent = "Orden de parada enviada por el socket Lovense.";
});
