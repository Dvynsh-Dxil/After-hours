const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, "public")));

const rooms = new Map();

function getRoom(roomId) {
  if (!rooms.has(roomId)) rooms.set(roomId, { mediaUrl: "", playing: false, currentTime: 0, updatedAt: Date.now() });
  return rooms.get(roomId);
}

io.on("connection", (socket) => {
  socket.on("join-room", ({ roomId, name }) => {
    if (!roomId) return;
    roomId = String(roomId).trim().toUpperCase().slice(0, 12);
    socket.join(roomId);
    socket.data.roomId = roomId;
    socket.data.name = String(name || "Guest").slice(0, 24);
    const room = getRoom(roomId);
    socket.emit("room-state", {
      mediaUrl: room.mediaUrl,
      playing: room.playing,
      currentTime: room.currentTime + (room.playing ? (Date.now() - room.updatedAt) / 1000 : 0)
    });
    io.to(roomId).emit("system-message", `${socket.data.name} joined the room`);
    io.to(roomId).emit("viewer-count", io.sockets.adapter.rooms.get(roomId)?.size || 1);
  });

  socket.on("set-media", ({ mediaUrl }) => {
    const roomId = socket.data.roomId;
    if (!roomId) return;
    const room = getRoom(roomId);
    room.mediaUrl = String(mediaUrl || "").trim();
    room.playing = false;
    room.currentTime = 0;
    room.updatedAt = Date.now();
    io.to(roomId).emit("media-changed", room.mediaUrl);
    io.to(roomId).emit("sync", { action: "pause", currentTime: 0 });
  });

  socket.on("playback", ({ action, currentTime }) => {
    const roomId = socket.data.roomId;
    if (!roomId) return;
    const room = getRoom(roomId);
    room.playing = action === "play";
    room.currentTime = Number.isFinite(Number(currentTime)) ? Math.max(0, Number(currentTime)) : 0;
    room.updatedAt = Date.now();
    socket.to(roomId).emit("sync", { action, currentTime: room.currentTime });
  });

  socket.on("chat-message", (message) => {
    const roomId = socket.data.roomId;
    if (!roomId) return;
    const clean = String(message || "").trim().slice(0, 300);
    if (clean) io.to(roomId).emit("chat-message", { name: socket.data.name || "Guest", message: clean });
  });

  socket.on("disconnect", () => {
    const roomId = socket.data.roomId;
    if (roomId) io.to(roomId).emit("viewer-count", io.sockets.adapter.rooms.get(roomId)?.size || 0);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Watch Party running at http://localhost:${PORT}`));