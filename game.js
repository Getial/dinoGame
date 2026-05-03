// ==================== CONSTANTES ====================

const GAME_W = 480;
const GAME_H = 854;
const GROUND_Y = 690;

const OBSTACLES_PER_LEVEL = 4; // fácil de ajustar
const MAX_LIVES = 5;
const BASE_SPEED = 6;
const SPEED_INCREMENT = 0.4;

// Dino display
const DINO_W = 100;
const DINO_H = 120;
const DINO_X = 70;

// Obstáculo (fuente 1536x1024 → ratio 3:2)
const OBS_W = 90;
const OBS_H = 60;
const OBS_GROUND_Y = GROUND_Y + 18; // pies del obstáculo, independiente del dino

// Frames individuales: usamos solo fila 2 del sprite (frames 4-7)
// — son los únicos con animación limpia sin artefactos de bordes.
// RUN_SEQUENCE: índices de los archivos frame_X.png a usar en orden.
const RUN_SEQUENCE = [4, 5, 6, 7];
const JUMP_FRAME = 4; // frame a mostrar cuando el dino está en el aire

// Dimensiones de cada frame fuente (para el drawImage)
const SP_FW = 384;
const SP_FH = 512;

// Posición Y del pie (px desde arriba en 512px) para cada frame de RUN_SEQUENCE
const FRAME_FOOT_Y = [319, 314, 309, 319];

const ANIM_SPEED = 6; // ticks de canvas por frame de sprite

// Física
const GRAVITY = 1.0;
const JUMP_VY = -19;
const JUMP_HOLD_BOOST = -0.65;
const MAX_HOLD_FRAMES = 16;
const INVUL_FRAMES = 90;

// Ciclo de dificultad por nivel
const DIFFICULTY_CYCLE = ["facil", "medio", "dificil"];

// ==================== ESTADO GLOBAL ====================

let state = "start";
let lives, level, score, maxScore;
let obstaclesCleared, speed;
let muted, bgAudio;
let allQuestions = [];
let currentQuestion = null;
let answerLocked = false;

// Dino — footY = posición canvas de los pies
let dino = {};
function resetDino() {
  dino = {
    footY: GROUND_Y,
    vy: 0,
    grounded: true,
    jumpHeld: false,
    holdFrames: 0,
    frame: 0, // índice en RUN_SEQUENCE (0-3)
    frameTick: 0,
    invulFrames: 0,
  };
}

// Obstáculo
let obs = {};
function spawnObs(firstOfLevel) {
  let extra;
  if (firstOfLevel) {
    extra = 400;
  } else {
    const roll = Math.random();
    if (roll < 0.25)
      extra = 150 + Math.random() * 150; // corto
    else if (roll < 0.65)
      extra = 300 + Math.random() * 300; // medio
    else extra = 600 + Math.random() * 400; // largo
  }
  obs = { x: GAME_W + extra };
}

// Fondo
let bgX = 0;
let bgScaledW = 0;

// Canvas y assets
let canvas, ctx;
let scaleX = 1,
  scaleY = 1;
const img = { frames: [] };

// ==================== ARRANQUE ====================

window.addEventListener("load", () => {
  canvas = document.getElementById("gameCanvas");
  ctx = canvas.getContext("2d");

  resize();
  window.addEventListener("resize", resize);

  fetch("preguntas_dinosaurios_100.json")
    .then((r) => r.json())
    .then((data) => {
      allQuestions = data;
    })
    .catch(() => {
      allQuestions = [];
    });

  loadImages().then(() => {
    if (img.bgGame) {
      bgScaledW = Math.round(
        (GAME_H * img.bgGame.naturalWidth) / img.bgGame.naturalHeight,
      );
    }
    loadStorage();
    setupInputs();
    updateStartUI();
    requestAnimationFrame(loop);
  });
});

function resize() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  scaleX = canvas.width / GAME_W;
  scaleY = canvas.height / GAME_H;
}

function loadImages() {
  // Cargar los 8 frames individuales desde assets/images/frames/
  const frameProm = Array.from(
    { length: 8 },
    (_, i) =>
      new Promise((res) => {
        const im = new Image();
        im.onload = () => {
          img.frames[i] = im;
          res();
        };
        im.onerror = () => res();
        im.src = `assets/images/frames/frame_${i}.png`;
      }),
  );

  const others = {
    bgGame: "assets/images/fondo_seamless.png",
    dinoPensativo: "assets/images/dino_pensativo.png",
    dinoRegalo: "assets/images/dino_regalo.png",
    obstacle: "assets/images/obstaculo.png",
  };
  const otherProm = Object.entries(others).map(
    ([k, src]) =>
      new Promise((res) => {
        const im = new Image();
        im.onload = () => {
          img[k] = im;
          res();
        };
        im.onerror = () => res();
        im.src = src;
      }),
  );

  return Promise.all([...frameProm, ...otherProm]);
}

// ==================== STORAGE ====================

// Colas barajadas por dificultad — garantizan ver todas las preguntas antes de repetir.
const questionQueues = { facil: [], medio: [], dificil: [] };

function shuffleArray(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function resetAllUsedIds() {
  ["facil", "medio", "dificil"].forEach((d) => {
    questionQueues[d] = [];
  });
}

function loadStorage() {
  maxScore = parseInt(localStorage.getItem("maxScore") || "0");
  muted = localStorage.getItem("isMuted") === "true";
  syncMuteUI();
}
function saveScore() {
  localStorage.setItem("maxScore", maxScore);
}
function saveMute() {
  localStorage.setItem("isMuted", muted);
}

// ==================== INPUT ====================

let jumpDown = false;

function setupInputs() {
  document.addEventListener("keydown", (e) => {
    if (e.code === "Space" || e.code === "ArrowUp") {
      e.preventDefault();
      if (state === "playing" && !jumpDown) tryJump();
      jumpDown = true;
      if (state === "playing") dino.jumpHeld = true;
    }
    if (e.code === "KeyP" || e.code === "Escape") togglePause();
  });
  document.addEventListener("keyup", (e) => {
    if (e.code === "Space" || e.code === "ArrowUp") {
      jumpDown = false;
      dino.jumpHeld = false;
    }
  });

  canvas.addEventListener(
    "touchstart",
    (e) => {
      e.preventDefault();
      if (state === "playing") {
        tryJump();
        dino.jumpHeld = true;
      }
    },
    { passive: false },
  );

  canvas.addEventListener(
    "touchend",
    (e) => {
      e.preventDefault();
      dino.jumpHeld = false;
    },
    { passive: false },
  );

  document.getElementById("btn-play").addEventListener("click", startGame);
  document.getElementById("btn-restart").addEventListener("click", startGame);
  document.getElementById("btn-home").addEventListener("click", goHome);
  document.getElementById("btn-home-pause").addEventListener("click", goHome);
  document.getElementById("btn-continue").addEventListener("click", onContinue);
  document.getElementById("btn-resume").addEventListener("click", togglePause);
  document.getElementById("btn-pause").addEventListener("click", togglePause);
  document
    .getElementById("btn-mute-start")
    .addEventListener("click", toggleMute);
  document
    .getElementById("btn-mute-game")
    .addEventListener("click", toggleMute);
  document.getElementById("btn-reset-q").addEventListener("click", () => {
    resetAllUsedIds();
    document.getElementById("btn-reset-q").textContent = "✓ Reiniciadas";
    setTimeout(() => {
      document.getElementById("btn-reset-q").textContent =
        "Reiniciar preguntas";
    }, 2000);
  });
}

function tryJump() {
  if (dino.grounded) {
    dino.vy = JUMP_VY;
    dino.grounded = false;
    dino.holdFrames = 0;
    playJump();
  }
}

// ==================== FLUJO DE JUEGO ====================

function startGame() {
  lives = MAX_LIVES;
  level = 1;
  score = 0;
  speed = BASE_SPEED;
  startLevel();
  showScreen("game");
  playBg();
}

function startLevel() {
  obstaclesCleared = 0;
  bgX = 0;
  resetDino();
  spawnObs(true);
  updateHUD();
  state = "playing";
}

function loseLife() {
  lives--;
  updateHUD();
  if (lives <= 0) gameOver();
}

function gameOver() {
  state = "gameover";
  stopBg();
  if (score > maxScore) {
    maxScore = score;
    saveScore();
  }
  document.getElementById("go-score").textContent = score;
  document.getElementById("go-max").textContent = maxScore;
  showScreen("gameover");
}

function goHome() {
  state = "start";
  stopBg();
  updateStartUI();
  showScreen("start");
}

function togglePause() {
  if (state === "playing") {
    state = "paused";
    showScreen("pause");
  } else if (state === "paused") {
    state = "playing";
    showScreen("game");
  }
}

// ==================== PANTALLAS ====================

function showScreen(name) {
  document
    .getElementById("start-screen")
    .classList.toggle("hidden", name !== "start");
  document
    .getElementById("hud")
    .classList.toggle("hidden", name !== "game" && name !== "question");
  document
    .getElementById("pause-screen")
    .classList.toggle("hidden", name !== "pause");
  document
    .getElementById("question-modal")
    .classList.toggle("hidden", name !== "question");
  document
    .getElementById("gameover-screen")
    .classList.toggle("hidden", name !== "gameover");
}

function updateStartUI() {
  document.getElementById("start-max-score").textContent = maxScore;
}

function updateHUD() {
  document.getElementById("hud-level").textContent = `Nivel ${level}`;
  document.getElementById("hud-score").textContent = `Puntos: ${score}`;
  document.getElementById("hud-obstacles").textContent =
    `${obstaclesCleared} / ${OBSTACLES_PER_LEVEL}`;
  document.getElementById("hud-lives").textContent =
    "❤️".repeat(lives) + "🖤".repeat(MAX_LIVES - lives);
}

// ==================== SISTEMA DE PREGUNTAS ====================

function getQuestionPoints(dificultad) {
  if (dificultad === "medio") return 2;
  if (dificultad === "dificil") return 3;
  return 1;
}

function getDifficultyForLevel(lvl) {
  return DIFFICULTY_CYCLE[(lvl - 1) % DIFFICULTY_CYCLE.length];
}

function showQuestion() {
  if (allQuestions.length === 0) {
    onCorrectAnswer(1);
    return;
  }

  state = "question";
  answerLocked = false;
  currentQuestion = getRandomQuestion();

  const badge = { facil: "⭐", medio: "⭐⭐", dificil: "⭐⭐⭐" };
  const pts = getQuestionPoints(currentQuestion.dificultad);

  document.getElementById("modal-dino-img").src =
    "assets/images/dino_pensativo.png";
  document.getElementById("modal-question").innerHTML =
    `<small style="color:#ff6b00">${badge[currentQuestion.dificultad] || "⭐"} Vale ${pts} punto${pts > 1 ? "s" : ""}</small><br>${currentQuestion.pregunta}`;
  document.getElementById("modal-result").classList.add("hidden");

  const optDiv = document.getElementById("modal-options");
  optDiv.innerHTML = "";
  [...currentQuestion.opciones]
    .sort(() => Math.random() - 0.5)
    .forEach((opt) => {
      const btn = document.createElement("button");
      btn.className = "option-btn";
      btn.textContent = opt;
      btn.addEventListener("click", () => onAnswer(opt, btn));
      optDiv.appendChild(btn);
    });

  showScreen("question");
}

function getRandomQuestion() {
  const difficulty = getDifficultyForLevel(level);
  let queue = questionQueues[difficulty];

  if (!queue || queue.length === 0) {
    const pool = allQuestions.filter((q) => q.dificultad === difficulty);
    questionQueues[difficulty] = shuffleArray(
      pool.length > 0 ? pool : allQuestions,
    );
    queue = questionQueues[difficulty];
  }

  return queue.pop();
}

function onAnswer(selected, clickedBtn) {
  if (answerLocked) return;
  answerLocked = true;

  const correct = selected === currentQuestion.respuesta;

  document.querySelectorAll(".option-btn").forEach((b) => {
    b.disabled = true;
    if (b.textContent === currentQuestion.respuesta) b.classList.add("correct");
    else if (b === clickedBtn && !correct) b.classList.add("wrong");
  });

  const resultDiv = document.getElementById("modal-result");
  const resultText = document.getElementById("modal-result-text");

  if (correct) {
    const pts = getQuestionPoints(currentQuestion.dificultad);
    document.getElementById("modal-dino-img").src =
      "assets/images/dino_regalo.png";
    resultText.style.color = "#4caf50";
    resultText.textContent = `¡Correcto! +${pts} punto${pts > 1 ? "s" : ""} 🎉`;
  } else {
    resultText.style.color = "#f44336";
    resultText.textContent = `Incorrecto. Era: ${currentQuestion.respuesta}`;
  }

  resultDiv.dataset.correct = correct;
  resultDiv.classList.remove("hidden");
}

function onContinue() {
  const correct =
    document.getElementById("modal-result").dataset.correct === "true";
  if (correct) {
    const pts = getQuestionPoints(currentQuestion.dificultad);
    onCorrectAnswer(pts);
  } else {
    loseLife();
    if (lives > 0) {
      startLevel();
      showScreen("game");
    }
  }
}

function onCorrectAnswer(pts) {
  score += pts || 1;
  level++;
  speed = BASE_SPEED + (level - 1) * SPEED_INCREMENT;
  if (score > maxScore) {
    maxScore = score;
    saveScore();
  }
  startLevel();
  showScreen("game");
}

// ==================== AUDIO ====================

function playJump() {
  if (muted) return;
  try {
    new Audio("assets/sounds/salto.mp3").play().catch(() => {});
  } catch (_) {}
}

function playBg() {
  if (muted) return;
  if (!bgAudio) {
    bgAudio = new Audio("assets/sounds/selva.mp3");
    bgAudio.loop = true;
    bgAudio.volume = 0.45;
  }
  bgAudio.play().catch(() => {});
}

function stopBg() {
  if (bgAudio) {
    bgAudio.pause();
    bgAudio.currentTime = 0;
  }
}

function toggleMute() {
  muted = !muted;
  saveMute();
  syncMuteUI();
  if (muted) stopBg();
  else if (state === "playing" || state === "question" || state === "paused")
    playBg();
}

function syncMuteUI() {
  const icon = muted ? "🔇" : "🔊";
  document.getElementById("mute-icon-start").textContent = icon;
  document.getElementById("btn-mute-game").textContent = icon;
}

document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    bgAudio?.pause();
  } else if (
    !muted &&
    (state === "playing" || state === "question" || state === "paused")
  ) {
    bgAudio?.play().catch(() => {});
  }
});

// ==================== GAME LOOP ====================

function loop() {
  requestAnimationFrame(loop);
  if (state === "playing") update();
  draw();
}

function update() {
  bgX -= speed * 0.4;
  if (bgScaledW > 0 && bgX <= -bgScaledW) bgX += bgScaledW;

  if (dino.jumpHeld && !dino.grounded && dino.holdFrames < MAX_HOLD_FRAMES) {
    dino.vy += JUMP_HOLD_BOOST;
    dino.holdFrames++;
  }

  dino.vy += GRAVITY;
  dino.footY += dino.vy;

  if (dino.footY >= GROUND_Y) {
    dino.footY = GROUND_Y;
    dino.vy = 0;
    dino.grounded = true;
    dino.holdFrames = 0;
  }

  // Animación solo cuando está en el suelo; dino.frame es índice en RUN_SEQUENCE
  if (dino.grounded) {
    dino.frameTick++;
    if (dino.frameTick >= ANIM_SPEED) {
      dino.frameTick = 0;
      dino.frame = (dino.frame + 1) % RUN_SEQUENCE.length;
    }
  }

  if (dino.invulFrames > 0) dino.invulFrames--;

  obs.x -= speed;
  if (obs.x + OBS_W < 0) {
    obstaclesCleared++;
    updateHUD();
    if (obstaclesCleared >= OBSTACLES_PER_LEVEL) {
      state = "pausing";
      setTimeout(showQuestion, 200);
      return;
    }
    spawnObs(false);
  }

  // Colisión
  if (dino.invulFrames === 0) {
    const footFrac = FRAME_FOOT_Y[dino.frame] / SP_FH;
    const dinoDrawY = dino.footY - footFrac * DINO_H;
    const dx = DINO_X + DINO_W * 0.22;
    const dy = dinoDrawY + DINO_H * 0.15;
    const dw = DINO_W * 0.56;
    const dh = dino.footY - dy - 4;
    const ox = obs.x + OBS_W * 0.12;
    const oy = OBS_GROUND_Y - OBS_H + OBS_H * 0.08;
    const ow = OBS_W * 0.76;
    const oh = OBS_H * 0.88;
    if (dx < ox + ow && dx + dw > ox && dy < oy + oh && dy + dh > oy) {
      loseLife();
      if (lives > 0) dino.invulFrames = INVUL_FRAMES;
    }
  }
}

// ==================== RENDERIZADO ====================

function draw() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (state === "start") return;

  ctx.save();
  ctx.scale(scaleX, scaleY);

  if (img.bgGame && bgScaledW > 0) {
    const bx = Math.round(bgX);
    ctx.drawImage(img.bgGame, bx, 0, bgScaledW, GAME_H);
    ctx.drawImage(img.bgGame, bx + bgScaledW, 0, bgScaledW, GAME_H);
    ctx.drawImage(img.bgGame, bx + bgScaledW * 2, 0, bgScaledW, GAME_H);
  }

  if (img.obstacle) {
    ctx.drawImage(
      img.obstacle,
      Math.round(obs.x),
      OBS_GROUND_Y - OBS_H,
      OBS_W,
      OBS_H,
    );
  }

  const blink =
    dino.invulFrames > 0 && Math.floor(dino.invulFrames / 5) % 2 === 0;
  if (!blink) {
    const seqIdx = dino.grounded ? dino.frame : 0;
    const frameImg = img.frames[RUN_SEQUENCE[seqIdx]];
    if (frameImg) {
      const footFrac = FRAME_FOOT_Y[seqIdx] / SP_FH;
      const drawY = Math.round(dino.footY - footFrac * DINO_H);
      ctx.drawImage(
        frameImg,
        0,
        0,
        SP_FW,
        SP_FH,
        DINO_X,
        drawY,
        DINO_W,
        DINO_H,
      );
    }
  }

  ctx.restore();
}
