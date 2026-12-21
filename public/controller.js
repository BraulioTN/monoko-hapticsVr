const socket = io();
const room = document.querySelector("#room");
const status = document.querySelector("#status");
const intensity = document.querySelector("#intensity");
document.querySelector("#amount").textContent = intensity.value + "%";
intensity.addEventListener("input", () => {
  document.querySelector("#amount").textContent = intensity.value + "%";
});
socket.on("connect", () => {
  socket.emit("join", room.value.trim());
  status.textContent = "Conectado. Esperando al Quest…";
});
socket.on("disconnect", () => { status.textContent = "Conexión perdida con el servidor."; });
socket.on("peer-status", (peer) => {
  if (peer.role === "quest") status.textContent = peer.connected ? "Quest conectado. Listo para probar." : "Quest desconectado.";
});
room.addEventListener("change", () => {
  socket.emit("join", room.value.trim());
});
const pulseButton = document.querySelector("#pulse");
let holding = false;
function sendHold(action) {
  socket.emit("haptic", {
    action,
    hand: document.querySelector("#hand").value,
    intensity: Number(intensity.value) / 100,
    duration: 250
  });
  status.textContent = action === "start" ? "Vibración mantenida… suelta para detener." : "Vibración detenida.";
}
function beginHold(event) {
  if (holding || !socket.connected) return;
  holding = true;
  event.preventDefault();
  sendHold("start");
}
function endHold() {
  if (!holding) return;
  holding = false;
  sendHold("stop");
}
pulseButton.addEventListener("pointerdown", beginHold);
window.addEventListener("pointerup", endHold);
window.addEventListener("pointercancel", endHold);
pulseButton.addEventListener("pointerleave", endHold);
pulseButton.addEventListener("keydown", (event) => {
  if ((event.key === " " || event.key === "Enter") && !event.repeat) beginHold(event);
});
pulseButton.addEventListener("keyup", (event) => {
  if (event.key === " " || event.key === "Enter") endHold();
});
window.addEventListener("blur", endHold);
