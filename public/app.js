const socket = io();

const WORLD_TOP = 330;
const WORLD_BOTTOM = 280;
const ROW_GAP = 76;

let me = null;
let state = { players: [], catches: [], seats: 500, activeBubble: null };
let toastTimer = null;
let currentBubbleId = null;
let lastCenteredSeat = null;
let pendingSeat = null;
let audioContext = null;
let plopTimer = null;
let audioUnlocked = false;
let soundEnabled = localStorage.getItem("quietFishingSound") !== "off";

const els = {
  pierWorld: document.querySelector("#pierWorld"),
  seats: document.querySelector("#seats"),
  bubbleLayer: document.querySelector("#bubbleLayer"),
  loginForm: document.querySelector("#loginForm"),
  sidePanel: document.querySelector("#sidePanel"),
  nameInput: document.querySelector("#nameInput"),
  playerCard: document.querySelector("#playerCard"),
  playerName: document.querySelector("#playerName"),
  castButton: document.querySelector("#castButton"),
  chatForm: document.querySelector("#chatForm"),
  chatInput: document.querySelector("#chatInput"),
  chatButton: document.querySelector("#chatButton"),
  wordMeter: document.querySelector("#wordMeter"),
  onlineCount: document.querySelector("#onlineCount"),
  fishCount: document.querySelector("#fishCount"),
  soundToggle: document.querySelector("#soundToggle"),
  catchFeed: document.querySelector("#catchFeed"),
  statusTitle: document.querySelector("#statusTitle"),
  toast: document.querySelector("#toast")
};

function words(text) {
  return text.trim().split(/\s+/).filter(Boolean);
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function showToast(message) {
  els.toast.textContent = message;
  els.toast.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.add("hidden"), 2600);
}

function unlockAmbientAudio() {
  if (!soundEnabled) return;
  if (audioUnlocked) return;
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (!AudioContext) return;

  audioContext = audioContext || new AudioContext();
  audioContext.resume?.();
  audioUnlocked = true;
  scheduleWaterPlop();
}

function playWaterPlop() {
  if (!soundEnabled) return;
  if (!audioContext || audioContext.state !== "running") return;

  const now = audioContext.currentTime;
  const master = audioContext.createGain();
  const low = audioContext.createOscillator();
  const high = audioContext.createOscillator();
  const filter = audioContext.createBiquadFilter();

  master.gain.setValueAtTime(0.0001, now);
  master.gain.exponentialRampToValueAtTime(0.055, now + 0.018);
  master.gain.exponentialRampToValueAtTime(0.0001, now + 0.58);

  low.type = "sine";
  low.frequency.setValueAtTime(165, now);
  low.frequency.exponentialRampToValueAtTime(78, now + 0.52);

  high.type = "triangle";
  high.frequency.setValueAtTime(520, now);
  high.frequency.exponentialRampToValueAtTime(170, now + 0.22);

  filter.type = "lowpass";
  filter.frequency.setValueAtTime(900, now);
  filter.frequency.exponentialRampToValueAtTime(220, now + 0.55);

  low.connect(filter);
  high.connect(filter);
  filter.connect(master);
  master.connect(audioContext.destination);

  low.start(now);
  high.start(now + 0.015);
  low.stop(now + 0.62);
  high.stop(now + 0.28);
}

function scheduleWaterPlop() {
  clearTimeout(plopTimer);
  if (!audioUnlocked || !soundEnabled) return;

  const tenMinutes = 10 * 60 * 1000;
  const softVariation = Math.floor(Math.random() * 45000);
  plopTimer = setTimeout(() => {
    playWaterPlop();
    scheduleWaterPlop();
  }, tenMinutes + softVariation);
}

function updateSoundToggle() {
  els.soundToggle.textContent = soundEnabled ? "Ljud på" : "Ljud av";
  els.soundToggle.setAttribute("aria-label", soundEnabled ? "Stäng av ljud" : "Slå på ljud");
  els.soundToggle.title = soundEnabled ? "Stäng av ljud" : "Slå på ljud";
  els.soundToggle.classList.toggle("is-off", !soundEnabled);
}

function playerBySeat(seat) {
  return state.players.find((player) => player.seat === seat);
}

function seatCount() {
  return Number(state.seats) || 500;
}

function worldHeight() {
  return WORLD_TOP + Math.ceil(seatCount() / 2) * ROW_GAP + WORLD_BOTTOM;
}

function seatPosition(seat) {
  const row = Math.floor(seat / 2);
  const leftSide = seat % 2 === 0;
  const wobble = ((row % 5) - 2) * 1.1;

  return {
    x: leftSide ? 38 + wobble : 62 - wobble,
    y: WORLD_TOP + row * ROW_GAP,
    side: leftSide ? "left" : "right",
    scale: 0.82 + (row % 4) * 0.025
  };
}

function fishingViewPosition() {
  return {
    x: 69,
    y: Math.round(window.innerHeight * 0.72),
    side: "right",
    scale: 1.05
  };
}

function scrollToSeat(seat) {
  const pos = seatPosition(seat);
  els.pierWorld.parentElement.scrollTo({
    top: Math.max(0, pos.y - window.innerHeight * 0.48),
    behavior: "smooth"
  });
}

function scrollToFishingView() {
  els.pierWorld.parentElement.scrollTo({ top: 0, behavior: "smooth" });
}

function updateStatus() {
  const seated = me && me.seat !== null && me.seat !== undefined;
  const placementActive = Boolean(me && !seated && pendingSeat === null);
  const placingDone = Boolean(seated || pendingSeat !== null);
  document.querySelector(".game-shell").classList.toggle("is-seated", Boolean(seated));
  document.querySelector(".game-shell").classList.toggle("placement-active", placementActive);
  document.querySelector(".game-shell").classList.toggle("placement-done", placingDone);
  els.sidePanel.classList.toggle("hidden", Boolean(me) && !seated);
  els.loginForm.classList.toggle("hidden", Boolean(me));
  els.playerCard.classList.toggle("hidden", !me);
  els.chatInput.disabled = !seated;
  els.chatButton.disabled = !seated || words(els.chatInput.value).length === 0 || words(els.chatInput.value).length > 30;
  els.castButton.disabled = !seated;
  els.onlineCount.textContent = state.players.length;
  els.fishCount.textContent = state.players.reduce((sum, player) => sum + player.score, 0);

  if (!me) {
    els.statusTitle.textContent = "...och får en tyst minut";
  } else if (!seated) {
    els.statusTitle.textContent = "Välj en lugn plats på kajen";
  } else {
    els.statusTitle.textContent = "Du sitter och fiskar i lugn och ro";
  }

  if (me) {
    const seatText = seated ? `Plats ${me.seat + 1}` : "Ingen plats vald";
    els.playerName.textContent = `${me.name} - ${seatText}`;
  }
}

updateSoundToggle();

function renderSeats() {
  const occupied = new Set(state.players.filter((player) => player.seat !== null).map((player) => player.seat));
  const totalSeats = seatCount();
  const seated = me && me.seat !== null && me.seat !== undefined;
  const placementActive = Boolean(me && !seated && pendingSeat === null);
  const placingDone = seated || pendingSeat !== null;
  const seatsToRender = seated
    ? [me.seat]
    : pendingSeat !== null
      ? []
      : placementActive
        ? Array.from({ length: totalSeats }, (_, seat) => seat)
        : [];
  els.pierWorld.style.minHeight = placementActive ? `${worldHeight()}px` : "100vh";
  els.seats.innerHTML = seatsToRender
    .map((seat) => {
      const pos = seated ? fishingViewPosition() : seatPosition(seat);
      const player = playerBySeat(seat);
      const hasPlayer = Boolean(player);
      const occupiedClass = occupied.has(seat) ? "occupied" : "";
      const isMine = me && me.seat === seat;
      const buttonLabel = occupied.has(seat) && !isMine ? `Plats ${seat + 1} är upptagen` : isMine ? "Din plats" : `Sätt dig på plats ${seat + 1}`;
      const occupiedAttrs = occupied.has(seat) && !isMine ? `aria-disabled="true" title="Upptagen"` : "";
      const avatarIndex = player?.avatar || ((seat % 4) + 1);
      const avatarMarkup = player && seated
        ? `<div class="avatar" style="--player-color:${player.color};--seat-scale:${pos.scale}">
             <img src="/assets/fisher-${avatarIndex}.png" alt="" draggable="false" />
             <span class="name-tag">${escapeHtml(player.name)}</span>
           </div>`
        : "";

      return `<div class="seat ${hasPlayer ? "has-player" : "is-empty"} side-${pos.side}" style="left:${pos.x}%;top:${pos.y}px;--seat-scale:${pos.scale}">
        <div class="spot-rod" aria-hidden="true"><span></span></div>
        ${placingDone ? "" : `<button class="seat-button ${occupiedClass}" type="button" data-seat="${seat}" aria-label="${buttonLabel}" ${occupiedAttrs}>${seat + 1}</button>`}
        ${avatarMarkup}
      </div>`;
    })
    .join("");

  els.seats.querySelectorAll(".seat-button:not(.occupied)").forEach((button) => {
    button.addEventListener("click", () => {
      if (!me) {
        showToast("Logga in först, sedan kan du sätta dig.");
        return;
      }
      unlockAmbientAudio();
      pendingSeat = Number(button.dataset.seat);
      updateStatus();
      renderSeats();
      scrollToSeat(pendingSeat);
      socket.emit("seat:take", { seat: pendingSeat });
    });
  });
}

function renderFeed() {
  if (state.catches.length === 0) {
    els.catchFeed.innerHTML = `<div class="feed-item"><strong>Inget särskilt händer</strong><span>Det är lite det som är poängen.</span></div>`;
    return;
  }

  els.catchFeed.innerHTML = state.catches
    .map((entry) => {
      const mode = entry.manual ? "aktivt kast" : "lugnt fiske";
      return `<div class="feed-item">
        <strong>${escapeHtml(entry.name)} fick ${escapeHtml(entry.fish)}</strong>
        <span>${entry.weight} kg - ${mode}</span>
      </div>`;
    })
    .join("");
}

function render() {
  renderSeats();
  renderFeed();
  updateStatus();
}

function showBubble(bubble) {
  const pos = me && me.seat !== null && me.seat !== undefined && bubble.playerId === me.id ? fishingViewPosition() : seatPosition(bubble.seat);
  const left = Math.min(84, Math.max(16, pos.x + bubble.drift / 8));
  const top = Math.max(120, pos.y - 28);
  const lift = `${bubble.lift}px`;
  const drift = `${bubble.drift}px`;

  els.bubbleLayer.innerHTML = `<div class="speech ${bubble.variant}" style="left:${left}%;top:${top}px;--speaker-color:${bubble.color};--lift:${lift};--drift:${drift}">
    <strong>${escapeHtml(bubble.name)}</strong>
    <p>${escapeHtml(bubble.text)}</p>
  </div>`;
  currentBubbleId = bubble.id;
}

els.loginForm.addEventListener("submit", (event) => {
  event.preventDefault();
  unlockAmbientAudio();
  socket.emit("login", { name: els.nameInput.value });
});

els.chatInput.addEventListener("input", () => {
  const count = words(els.chatInput.value).length;
  els.wordMeter.textContent = `${count}/30`;
  els.wordMeter.classList.toggle("over", count > 30);
  els.chatButton.disabled = !me || me.seat === null || count === 0 || count > 30;
});

els.chatForm.addEventListener("submit", (event) => {
  event.preventDefault();
  unlockAmbientAudio();
  const count = words(els.chatInput.value).length;
  if (count > 30) {
    showToast("Max 30 ord i en pratbubbla.");
    return;
  }
  socket.emit("say", { text: els.chatInput.value });
  els.chatInput.value = "";
  els.chatInput.dispatchEvent(new Event("input"));
});

els.castButton.addEventListener("click", () => {
  unlockAmbientAudio();
  socket.emit("cast");
});

els.soundToggle.addEventListener("click", () => {
  soundEnabled = !soundEnabled;
  localStorage.setItem("quietFishingSound", soundEnabled ? "on" : "off");
  updateSoundToggle();

  if (!soundEnabled) {
    clearTimeout(plopTimer);
    return;
  }

  unlockAmbientAudio();
});

socket.on("connect", () => {
  if (me) socket.emit("login", { name: me.name });
});

socket.on("me", (player) => {
  me = player;
  if (me.seat !== null && me.seat !== undefined) pendingSeat = null;
  render();
  if (me.seat !== null && me.seat !== undefined && me.seat !== lastCenteredSeat) {
    lastCenteredSeat = me.seat;
    requestAnimationFrame(scrollToFishingView);
  }
});

socket.on("state", (nextState) => {
  state = nextState;
  if (me) {
    const freshMe = state.players.find((player) => player.id === me.id);
    if (freshMe) {
      me = freshMe;
      if (me.seat !== null && me.seat !== undefined) pendingSeat = null;
    }
  }
  render();
  if (state.activeBubble && state.activeBubble.id !== currentBubbleId) showBubble(state.activeBubble);
});

socket.on("bubble:show", showBubble);
socket.on("bubble:hide", () => {
  els.bubbleLayer.innerHTML = "";
  currentBubbleId = null;
});

socket.on("catch", (entry) => {
  showToast(`${entry.name} fick ${entry.fish} på ${entry.weight} kg!`);
});

socket.on("toast", showToast);
