const socket = window.monokoIo();
const room = document.querySelector("#room");
const status = document.querySelector("#status");
const intensity = document.querySelector("#intensity");
const locked = { left: false, right: false };
document.querySelector("#amount").textContent = intensity.value + "%";
intensity.addEventListener("input", () => { document.querySelector("#amount").textContent = intensity.value + "%"; });
socket.on("connect", () => { socket.emit("join", room.value.trim()); status.textContent = "Conectado. Esperando al Quest…"; });
socket.on("disconnect", () => { status.textContent = "Conexión perdida con el servidor."; });
socket.on("peer-status", (peer) => { if (peer.role === "quest") status.textContent = peer.connected ? "Quest conectado. Listo para probar." : "Quest desconectado."; });
room.addEventListener("change", () => socket.emit("join", room.value.trim()));

function send(hand, action) {
  if (!socket.connected) { status.textContent = "Sin conexión con el servidor."; return; }
  socket.emit("haptic", { action, hand, intensity: Number(intensity.value) / 100, duration: 250 });
  status.textContent = action === "stop" ? `Vibración ${hand === "both" ? "detenida" : "detenida: " + hand}.` : `Vibración activa: ${hand}.`;
}
function setLock(hand, value) {
  locked[hand] = value;
  const button = document.querySelector(`.lock-button[data-hand="${hand}"]`);
  button.setAttribute("aria-pressed", String(value));
  button.textContent = value ? "🔒 Fijado: vibrando" : "🔒 Fijar apagado";
  send(hand, value ? "start" : "stop");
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
document.querySelector("#stop-all").addEventListener("click", () => { setLock("left", false); setLock("right", false); send("both", "stop"); });

const lovenseButton = document.querySelector("#lovense-link");
const lovenseStatus = document.querySelector("#lovense-status");
const lovenseQr = document.querySelector("#lovense-qr");
const lovensePosition = document.querySelector("#lovense-position");
let lastRemoteAction = "";
let lastRemoteAt = 0;
socket.on("solace-motion", (data) => {
  if (!lovenseSocket?.connected || !lovenseToyId) {
    if (lovenseStatus.textContent !== "Sin enlace Lovense activo; el movimiento del Quest no se envió.") {
      lovenseStatus.textContent = "Sin enlace Lovense activo; el movimiento del Quest no se envió.";
    }
    return;
  }
  if (!data.active) {
    if (lastRemoteAction !== "Stop") {
      lovenseSocket.emit("basicapi_send_toy_command_ts", { command: "Function", action: "Stop", timeSec: 0, toy: lovenseToyId, apiVer: 1 });
      lovenseStatus.textContent = "Gatillo suelto: movimiento detenido.";
    }
    lastRemoteAction = "Stop";
    return;
  }
  const position = Math.max(0, Math.min(100, Math.round(Number(data.position) || 50)));
  const center = Math.max(10, Math.min(90, position));
  const strokeMin = center - 10;
  const strokeMax = center + 10;
  const thrust = Math.max(1, Math.min(20, Math.round(Math.max(0.04, Number(data.speed) || 0) * 20)));
  const action = `Stroke:${strokeMin}-${strokeMax},Thrusting:${thrust}`;
  const now = performance.now();
  if (action === lastRemoteAction || now - lastRemoteAt < 150) return;
  lovenseSocket.emit("basicapi_send_toy_command_ts", {
    command: "Function", action, timeSec: 0, stopPrevious: 1, toy: lovenseToyId, apiVer: 1
  });
  lastRemoteAction = action;
  lastRemoteAt = now;
  lovenseStatus.textContent = `Mando: ${position}%; recorrido ${strokeMin}–${strokeMax}; velocidad ${thrust}/20.`;
});
let lovenseSocket = null;
let lovenseToyId = null;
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
