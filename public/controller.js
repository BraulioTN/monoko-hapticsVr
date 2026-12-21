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
