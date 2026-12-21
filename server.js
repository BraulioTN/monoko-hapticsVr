const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

app.use(express.static("public"));

io.on("connection", (socket) => {
  socket.on("join", (room) => {
    if (typeof room !== "string" || !/^[a-zA-Z0-9_-]{3,32}$/.test(room)) return;
    if (socket.data.room) socket.leave(socket.data.room);
    socket.join(room);
    socket.data.room = room;
    socket.data.role = "controller";
    socket.to(room).emit("peer-status", { role: socket.data.role, connected: true });
    socket.emit("room-status", { room, peers: io.sockets.adapter.rooms.get(room)?.size || 1 });
  });

  socket.on("join-quest", (room) => {
    if (typeof room !== "string" || !/^[a-zA-Z0-9_-]{3,32}$/.test(room)) return;
    if (socket.data.room) socket.leave(socket.data.room);
    socket.join(room);
    socket.data.room = room;
    socket.data.role = "quest";
    socket.to(room).emit("peer-status", { role: "quest", connected: true });
    socket.emit("room-status", { room, peers: io.sockets.adapter.rooms.get(room)?.size || 1 });
  });

  socket.on("haptic", (data) => {
    const room = socket.data.room;
    if (!room || socket.data.role !== "controller" || !data || !["left", "right", "both", "stop"].includes(data.hand)) return;
    socket.to(room).emit("haptic", {
      hand: data.hand,
      intensity: Math.max(0, Math.min(1, Number(data.intensity) || 0)),
      duration: Math.max(50, Math.min(2000, Number(data.duration) || 250)),
      action: ["stop", "start", "pulse"].includes(data.action) ? data.action : "pulse"
    });
  });

  socket.on("disconnect", () => {
    if (socket.data.room && socket.data.role) socket.to(socket.data.room).emit("peer-status", { role: socket.data.role, connected: false });
  });
});

const port = process.env.PORT || 3000;
server.listen(port, () => console.log(`Monoko Haptics running on port ${port}`));
