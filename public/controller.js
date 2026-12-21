const socket = io();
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
lovensePosition?.addEventListener("input", () => { document.querySelector("#lovense-position-value").textContent = `${lovensePosition.value}%`; });
lovenseButton?.addEventListener("click", async () => {
  const uid = document.querySelector("#lovense-uid").value.trim();
  lovenseButton.disabled = true;
  lovenseQr.hidden = true;
  lovenseStatus.textContent = "Solicitando QR a Lovense…";
  try {
    const response = await fetch("/api/lovense/qr", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || `Error HTTP ${response.status}`);
    lovenseQr.src = data.qr;
    lovenseQr.hidden = false;
    lovenseStatus.textContent = "Escanea este QR con Lovense Remote para vincular el juguete.";
  } catch (error) {
    lovenseQr.removeAttribute("src");
    lovenseStatus.textContent = `No se pudo generar el QR: ${error.message}`;
  } finally {
    lovenseButton.disabled = false;
  }
});

document.querySelector("#lovense-send-position")?.addEventListener("click", async () => {
  const uid = document.querySelector("#lovense-uid").value.trim();
  lovenseStatus.textContent = "Enviando posición…";
  try {
    const response = await fetch("/api/lovense/command", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ uid, position: Number(lovensePosition.value) }) });
    const data = await response.json();
    if (!response.ok || !data.ok) throw new Error(data.error || data.message || "Lovense no confirmó la posición");
    lovenseStatus.textContent = `Posición ${lovensePosition.value}% enviada.`;
  } catch (error) { lovenseStatus.textContent = `No se pudo mover: ${error.message}`; }
});

document.querySelector("#lovense-stop")?.addEventListener("click", async () => {
  const uid = document.querySelector("#lovense-uid").value.trim();
  lovenseStatus.textContent = "Enviando parada…";
  try {
    const response = await fetch("/api/lovense/command", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ uid, stop: true }) });
    const data = await response.json();
    if (!response.ok || !data.ok) throw new Error(data.error || data.message || "Lovense no confirmó la parada");
    lovenseStatus.textContent = "Parada enviada a Lovense Remote.";
  } catch (error) { lovenseStatus.textContent = `No se pudo detener: ${error.message}`; }
});
