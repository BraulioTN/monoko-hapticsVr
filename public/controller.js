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
document.querySelector("#pulse").addEventListener("click", () => {
  socket.emit("haptic", {
    hand: document.querySelector("#hand").value,
    intensity: Number(intensity.value) / 100,
    duration: Number(document.querySelector("#duration").value)
  });
  status.textContent = "Orden de vibración enviada.";
});
