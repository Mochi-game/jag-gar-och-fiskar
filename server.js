const express = require("express");
const http = require("http");
const path = require("path");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3030;
const MAX_WORDS = 30;
const SEAT_COUNT = 500;

const colors = ["#ef6f6c", "#4dabf7", "#ffd166", "#57cc99", "#b197fc", "#ff922b", "#74c0fc", "#f783ac"];
const fishNames = ["abborre", "gädda", "regnbåge", "lake", "braxen", "monsterstort napp"];
const players = new Map();
const catches = [];
const bubbleQueue = [];
let activeBubble = null;
let bubbleTimer = null;

app.use(express.static(path.join(__dirname, "public")));

app.get("/health", (req, res) => {
  res.status(200).json({ ok: true });
});

function cleanName(value) {
  return String(value || "")
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 22);
}

function cleanMessage(value) {
  const text = String(value || "")
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .trim();

  return text.split(" ").filter(Boolean).slice(0, MAX_WORDS).join(" ").slice(0, 240);
}

function wordCount(value) {
  return String(value || "").trim().split(/\s+/).filter(Boolean).length;
}

function publicPlayer(player) {
  return {
    id: player.id,
    name: player.name,
    seat: player.seat,
    color: player.color,
    avatar: player.avatar,
    score: player.score,
    fishing: player.fishing,
    joinedAt: player.joinedAt
  };
}

function publicState() {
  return {
    players: [...players.values()].map(publicPlayer),
    catches,
    activeBubble,
    seats: SEAT_COUNT
  };
}

function broadcastState() {
  io.emit("state", publicState());
}

function randomBetween(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function showNextBubble() {
  if (activeBubble || bubbleQueue.length === 0) return;

  const next = bubbleQueue.shift();
  activeBubble = {
    ...next,
    drift: randomBetween(-36, 36),
    lift: randomBetween(76, 126),
    variant: ["rise", "tilt", "float"][randomBetween(0, 2)]
  };

  io.emit("bubble:show", activeBubble);

  bubbleTimer = setTimeout(() => {
    io.emit("bubble:hide", activeBubble.id);
    activeBubble = null;
    bubbleTimer = setTimeout(showNextBubble, randomBetween(650, 1500));
  }, randomBetween(15600, 20800));
}

function queueBubble(player, text) {
  bubbleQueue.push({
    id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    playerId: player.id,
    name: player.name,
    seat: player.seat,
    color: player.color,
    text,
    createdAt: Date.now()
  });
  showNextBubble();
}

function occupiedSeats() {
  return new Set([...players.values()].filter((player) => player.seat !== null).map((player) => player.seat));
}

function addCatch(player, manual = false) {
  const fish = fishNames[randomBetween(0, fishNames.length - 1)];
  const weight = (Math.random() * 3.8 + 0.2).toFixed(1);
  const entry = {
    id: `${Date.now()}-${player.id}`,
    playerId: player.id,
    name: player.name,
    fish,
    weight,
    manual,
    at: Date.now()
  };

  player.score += 1;
  catches.unshift(entry);
  catches.splice(8);
  io.emit("catch", entry);
  broadcastState();
}

setInterval(() => {
  const seatedPlayers = [...players.values()].filter((player) => player.seat !== null && player.fishing);
  seatedPlayers.forEach((player) => {
    if (Math.random() < 0.015) addCatch(player);
  });
}, 15000);

io.on("connection", (socket) => {
  socket.emit("state", publicState());

  socket.on("login", ({ name }) => {
    const cleaned = cleanName(name);
    if (!cleaned) {
      socket.emit("toast", "Skriv ett namn för att logga in.");
      return;
    }

    const existing = players.get(socket.id);
    const player = {
      id: socket.id,
      name: cleaned,
      seat: existing?.seat ?? null,
      color: existing?.color ?? colors[players.size % colors.length],
      avatar: existing?.avatar ?? ((players.size % 4) + 1),
      score: existing?.score ?? 0,
      fishing: existing?.fishing ?? false,
      joinedAt: existing?.joinedAt ?? Date.now(),
      lastCastAt: existing?.lastCastAt ?? 0
    };

    players.set(socket.id, player);
    socket.emit("me", publicPlayer(player));
    broadcastState();
  });

  socket.on("seat:take", ({ seat }) => {
    const player = players.get(socket.id);
    const nextSeat = Number(seat);
    if (!player || !Number.isInteger(nextSeat) || nextSeat < 0 || nextSeat >= SEAT_COUNT) return;

    const seats = occupiedSeats();
    if (seats.has(nextSeat) && player.seat !== nextSeat) {
      socket.emit("toast", "Den platsen är redan upptagen.");
      return;
    }

    player.seat = nextSeat;
    player.fishing = true;
    socket.emit("me", publicPlayer(player));
    queueBubble(player, `${player.name} går och fiskar en stund.`);
    broadcastState();
  });

  socket.on("cast", () => {
    const player = players.get(socket.id);
    if (!player || player.seat === null) return;

    const now = Date.now();
    if (now - player.lastCastAt < 4500) {
      socket.emit("toast", "Vänta lite innan nästa kast.");
      return;
    }

    player.lastCastAt = now;
    if (Math.random() < 0.55) addCatch(player, true);
    else socket.emit("toast", "Flötet guppar, men inget napp än.");
  });

  socket.on("say", ({ text }) => {
    const player = players.get(socket.id);
    if (!player || player.seat === null) return;

    const cleaned = cleanMessage(text);
    if (!cleaned) return;

    if (wordCount(text) > MAX_WORDS) {
      socket.emit("toast", `Max ${MAX_WORDS} ord i en pratbubbla.`);
      return;
    }

    queueBubble(player, cleaned);
  });

  socket.on("disconnect", () => {
    players.delete(socket.id);
    broadcastState();
  });
});

server.listen(PORT, () => {
  console.log(`Jag går och fiskar och får en tyst minut körs på http://localhost:${PORT}`);
});
