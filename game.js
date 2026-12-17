(() => {
  "use strict";

  /* ------------------------------------------------------------------------ */
  /* Configuration                                                            */
  /* ------------------------------------------------------------------------ */

  const GRID = 22;
  const BONUS_EVERY = 5;
  const BONUS_DURATION = 7000;
  const TAU = Math.PI * 2;

  const STORAGE = {
    best: "neon-snake.best.v1",
    difficulty: "neon-snake.difficulty.v1",
    sound: "neon-snake.sound.v1",
  };

  const DIFFICULTIES = {
    easy: {
      label: "悠闲",
      hint: "慢速开局，适合熟悉操作。",
      base: 150,
      step: 5,
      min: 95,
    },
    normal: {
      label: "标准",
      hint: "经典节奏，每吃两个果实加速一档。",
      base: 115,
      step: 4,
      min: 70,
    },
    hard: {
      label: "疾速",
      hint: "更快开局，留给反应的时间更少。",
      base: 85,
      step: 3,
      min: 55,
    },
  };

  const KEY_TO_DIR = {
    ArrowUp: { x: 0, y: -1 },
    KeyW: { x: 0, y: -1 },
    ArrowDown: { x: 0, y: 1 },
    KeyS: { x: 0, y: 1 },
    ArrowLeft: { x: -1, y: 0 },
    KeyA: { x: -1, y: 0 },
    ArrowRight: { x: 1, y: 0 },
    KeyD: { x: 1, y: 0 },
  };

  const DIRS = {
    up: { x: 0, y: -1 },
    down: { x: 0, y: 1 },
    left: { x: -1, y: 0 },
    right: { x: 1, y: 0 },
  };

  /* ------------------------------------------------------------------------ */
  /* DOM                                                                      */
  /* ------------------------------------------------------------------------ */

  const canvas = document.querySelector("#game");
  const ctx = canvas.getContext("2d");
  const boardFrame = document.querySelector("#boardFrame");
  const boardScreen = document.querySelector("#boardScreen");
  const overlay = document.querySelector("#overlay");
  const scoreEl = document.querySelector("#score");
  const bestEl = document.querySelector("#best");
  const lengthEl = document.querySelector("#length");
  const speedEl = document.querySelector("#speed");
  const modeHint = document.querySelector("#modeHint");
  const modeButtons = Array.from(document.querySelectorAll(".mode-btn"));
  const soundBtn = document.querySelector("#soundBtn");
  const soundState = document.querySelector("#soundState");
  const startBtn = document.querySelector("#startBtn");
  const resumeBtn = document.querySelector("#resumeBtn");
  const restartBtn = document.querySelector("#restartBtn");
  const againBtn = document.querySelector("#againBtn");
  const againLabel = document.querySelector("#againLabel");
  const finalScore = document.querySelector("#finalScore");
  const finalBest = document.querySelector("#finalBest");
  const overKicker = document.querySelector("#overKicker");
  const overTitle = document.querySelector("#overTitle");
  const overMessage = document.querySelector("#overMessage");
  const recordBadge = document.querySelector("#recordBadge");
  const playPauseBtn = document.querySelector("#playPauseBtn");
  const padButtons = Array.from(document.querySelectorAll(".pad-btn[data-dir]"));

  /* ------------------------------------------------------------------------ */
  /* Preferences & storage                                                    */
  /* ------------------------------------------------------------------------ */

  function readStorage(key) {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  function writeStorage(key, value) {
    try {
      window.localStorage.setItem(key, String(value));
    } catch {
      /* Storage can be unavailable in private mode or under file://. */
    }
  }

  function loadBest() {
    const parsed = Number.parseInt(readStorage(STORAGE.best) ?? "0", 10);
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
  }

  function loadDifficulty() {
    const saved = readStorage(STORAGE.difficulty);
    return saved && Object.prototype.hasOwnProperty.call(DIFFICULTIES, saved) ? saved : "normal";
  }

  function loadSound() {
    return readStorage(STORAGE.sound) !== "off";
  }

  const motionQuery = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
  let reduceMotion = Boolean(motionQuery && motionQuery.matches);
  if (motionQuery && motionQuery.addEventListener) {
    motionQuery.addEventListener("change", (event) => {
      reduceMotion = event.matches;
    });
  }

  /* ------------------------------------------------------------------------ */
  /* State                                                                    */
  /* ------------------------------------------------------------------------ */

  let status = "idle"; // idle | running | paused | over | won
  let snake = [];
  let dir = { x: 1, y: 0 };
  let dirQueue = [];
  let food = null;
  let bonus = null; // { x, y, remaining }
  let score = 0;
  let best = loadBest();
  let foodCount = 0;
  let difficulty = loadDifficulty();
  let tickMs = DIFFICULTIES[difficulty].base;
  let accumulator = 0;
  let soundOn = loadSound();
  let didBeatBest = false;
  let particles = [];
  let floaters = [];
  let pulseTime = 0;
  let lastFrame = 0;
  let viewSize = 0;
  let dpr = 1;
  let swipeStart = null;
  let audioCtx = null;

  /* ------------------------------------------------------------------------ */
  /* Helpers                                                                  */
  /* ------------------------------------------------------------------------ */

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function mixRgb(a, b, t) {
    return [
      Math.round(lerp(a[0], b[0], t)),
      Math.round(lerp(a[1], b[1], t)),
      Math.round(lerp(a[2], b[2], t)),
    ];
  }

  function rgb(color, alpha = 1) {
    if (alpha >= 1) {
      return `rgb(${color[0]}, ${color[1]}, ${color[2]})`;
    }
    return `rgba(${color[0]}, ${color[1]}, ${color[2]}, ${alpha})`;
  }

  function pad3(value) {
    return String(Math.max(0, Math.floor(value))).padStart(3, "0");
  }

  function focusEl(element) {
    if (!element) return;
    try {
      element.focus({ preventScroll: true });
    } catch {
      try {
        element.focus();
      } catch {
        /* Ignore focus errors. */
      }
    }
  }

  function isInteractiveTarget(target) {
    return (
      target instanceof Element &&
      Boolean(target.closest("button, a, input, select, textarea, [contenteditable='true']"))
    );
  }

  /* ------------------------------------------------------------------------ */
  /* Rules                                                                    */
  /* ------------------------------------------------------------------------ */

  function createInitialSnake() {
    const midY = Math.floor(GRID / 2);
    const midX = Math.floor(GRID / 2);
    return [
      { x: midX, y: midY },
      { x: midX - 1, y: midY },
      { x: midX - 2, y: midY },
    ];
  }

  function computeTick() {
    const config = DIFFICULTIES[difficulty];
    return Math.max(config.min, config.base - Math.floor(foodCount / 2) * config.step);
  }

  function getLevel() {
    const config = DIFFICULTIES[difficulty];
    const maxSteps = Math.max(0, Math.floor((config.base - config.min) / config.step));
    return 1 + Math.min(maxSteps, Math.floor(foodCount / 2));
  }

  function pickEmptyCell() {
    const blocked = new Uint8Array(GRID * GRID);
    for (const segment of snake) {
      blocked[segment.y * GRID + segment.x] = 1;
    }
    if (bonus) blocked[bonus.y * GRID + bonus.x] = 1;
    if (food) blocked[food.y * GRID + food.x] = 1;

    const empty = [];
    for (let i = 0; i < blocked.length; i += 1) {
      if (!blocked[i]) empty.push(i);
    }
    if (empty.length === 0) return null;

    const index = empty[Math.floor(Math.random() * empty.length)];
    return { x: index % GRID, y: Math.floor(index / GRID) };
  }

  function resetIdleState() {
    status = "idle";
    snake = createInitialSnake();
    dir = { x: 1, y: 0 };
    dirQueue = [];
    score = 0;
    foodCount = 0;
    didBeatBest = false;
    bonus = null;
    food = null;
    particles = [];
    floaters = [];
    tickMs = computeTick();
    accumulator = 0;
    food = pickEmptyCell();
    updateHud();
    syncPlayButton();
  }

  function startGame(initialDir = null) {
    let startDir = { x: 1, y: 0 };
    if (initialDir && !(initialDir.x === -1 && initialDir.y === 0)) {
      startDir = { x: initialDir.x, y: initialDir.y };
    }

    boardFrame.classList.remove("is-shaking");
    status = "running";
    snake = createInitialSnake();
    dir = startDir;
    dirQueue = [];
    score = 0;
    foodCount = 0;
    didBeatBest = false;
    bonus = null;
    food = null;
    particles = [];
    floaters = [];
    pulseTime = 0;
    tickMs = computeTick();
    accumulator = 0;
    food = pickEmptyCell();
    lastFrame = performance.now();

    updateHud();
    syncPlayButton();
    overlay.dataset.result = "";
    showOverlay(null);
    focusEl(canvas);
    playSound("start");
  }

  function pauseGame() {
    if (status !== "running") return;
    status = "paused";
    dirQueue = [];
    syncPlayButton();
    showOverlay("paused");
    focusEl(resumeBtn);
    playSound("pause");
  }

  function resumeGame() {
    if (status !== "paused") return;
    status = "running";
    accumulator = 0;
    lastFrame = performance.now();
    showOverlay(null);
    syncPlayButton();
    focusEl(canvas);
    playSound("resume");
  }

  function endGame(reason) {
    if (status !== "running") return;
    status = "over";
    dirQueue = [];
    bonus = null;
    accumulator = 0;
    syncPlayButton();
    triggerShake();
    playSound("die");
    showGameOverOverlay(reason);
    focusEl(againBtn);
  }

  function winGame() {
    if (status !== "running") return;
    status = "won";
    dirQueue = [];
    bonus = null;
    accumulator = 0;
    syncPlayButton();
    playSound("win");
    showWinOverlay();
    focusEl(againBtn);
  }

  function step() {
    if (dirQueue.length > 0) {
      const next = dirQueue.shift();
      if (!(next.x === -dir.x && next.y === -dir.y)) {
        dir = next;
      }
    }

    const head = snake[0];
    const nx = head.x + dir.x;
    const ny = head.y + dir.y;

    if (nx < 0 || ny < 0 || nx >= GRID || ny >= GRID) {
      endGame("wall");
      return;
    }

    const eatsFood = Boolean(food && nx === food.x && ny === food.y);
    const eatsBonus = Boolean(bonus && nx === bonus.x && ny === bonus.y);
    const grow = (eatsFood ? 1 : 0) + (eatsBonus ? 2 : 0);

    // The tail vacates its cell this tick unless the snake is growing.
    const checkLength = grow > 0 ? snake.length : snake.length - 1;
    for (let i = 0; i < checkLength; i += 1) {
      if (snake[i].x === nx && snake[i].y === ny) {
        endGame("self");
        return;
      }
    }

    snake.unshift({ x: nx, y: ny });
    if (grow === 0) {
      snake.pop();
    } else {
      for (let i = 1; i < grow; i += 1) {
        const tail = snake[snake.length - 1];
        snake.push({ x: tail.x, y: tail.y });
      }
    }

    let ate = false;

    if (eatsFood) {
      ate = true;
      score += 10;
      foodCount += 1;
      food = null;
      tickMs = computeTick();

      spawnBurst(nx + 0.5, ny + 0.5, ["#ffd7c2", "#ff9174", "#ff6046", "#f7f4e1"], 11, 3.6);
      floaters.push({
        x: nx + 0.5,
        y: ny + 0.5,
        text: "+10",
        life: 0.75,
        maxLife: 0.75,
        color: "#ffe1d4",
      });
      playSound("eat");

      if (foodCount % BONUS_EVERY === 0 && !bonus) {
        const emptyCount = GRID * GRID - snake.length;
        if (emptyCount >= 4) {
          const bonusCell = pickEmptyCell();
          if (bonusCell) {
            bonus = { x: bonusCell.x, y: bonusCell.y, remaining: BONUS_DURATION };
          }
        }
      }

      let nextFood = pickEmptyCell();
      if (!nextFood && bonus) {
        // Near a full board, let the normal fruit win the last free cell.
        bonus = null;
        nextFood = pickEmptyCell();
      }
      if (nextFood) food = nextFood;
    }

    if (eatsBonus) {
      ate = true;
      score += 50;
      bonus = null;

      spawnBurst(
        nx + 0.5,
        ny + 0.5,
        ["#fff6c8", "#ffd166", "#ffb02e", "#ffffff", "#c8f560"],
        22,
        5.4
      );
      floaters.push({
        x: nx + 0.5,
        y: ny + 0.5,
        text: "+50",
        life: 0.95,
        maxLife: 0.95,
        color: "#ffe59a",
      });
      playSound("bonus");
    }

    if (ate) updateHud();

    if (!food) {
      winGame();
    }
  }

  function handleDirectionInput(next) {
    if (!next) return;

    if (status === "idle" || status === "over" || status === "won") {
      startGame(next);
      return;
    }
    if (status !== "running") return;

    const reference = dirQueue.length > 0 ? dirQueue[dirQueue.length - 1] : dir;
    if (next.x === reference.x && next.y === reference.y) return;
    if (next.x === -reference.x && next.y === -reference.y) return;
    if (dirQueue.length < 2) dirQueue.push(next);
  }

  /* ------------------------------------------------------------------------ */
  /* HUD, overlay & controls                                                  */
  /* ------------------------------------------------------------------------ */

  function updateHud() {
    if (score > best) {
      best = score;
      didBeatBest = true;
      writeStorage(STORAGE.best, best);
    }

    scoreEl.textContent = pad3(score);
    bestEl.textContent = pad3(best);
    lengthEl.textContent = String(snake.length);
    speedEl.textContent = `Lv.${getLevel()}`;
    speedEl.title = `每 ${Math.round(tickMs)} 毫秒移动一格`;
  }

  function syncSoundUI() {
    soundBtn.dataset.on = soundOn ? "true" : "false";
    soundBtn.setAttribute("aria-pressed", soundOn ? "true" : "false");
    soundState.textContent = soundOn ? "开" : "关";
  }

  function syncDifficultyUI() {
    for (const button of modeButtons) {
      const active = button.dataset.difficulty === difficulty;
      button.setAttribute("aria-pressed", active ? "true" : "false");
    }
    modeHint.textContent = DIFFICULTIES[difficulty].hint;
  }

  function syncPlayButton() {
    playPauseBtn.dataset.state = status;
    const label =
      status === "running"
        ? "暂停游戏"
        : status === "paused"
          ? "继续游戏"
          : status === "over" || status === "won"
            ? "再来一局"
            : "开始游戏";
    playPauseBtn.setAttribute("aria-label", label);
    playPauseBtn.title = label;
  }

  function restoreFocus() {
    if (status === "running") {
      focusEl(canvas);
    } else if (status === "paused") {
      focusEl(resumeBtn);
    } else if (status === "idle") {
      focusEl(startBtn);
    } else {
      focusEl(againBtn);
    }
  }

  function showOverlay(view) {
    if (!view) {
      overlay.hidden = true;
      overlay.dataset.view = "";
      return;
    }
    overlay.dataset.view = view;
    overlay.hidden = false;
    const card = overlay.querySelector(`.overlay-card[data-panel="${view}"]`);
    if (card) {
      card.style.animation = "none";
      void card.offsetWidth;
      card.style.animation = "";
    }
  }

  function showGameOverOverlay(reason) {
    finalScore.textContent = pad3(score);
    finalBest.textContent = pad3(best);
    overKicker.textContent = "GAME OVER";
    overTitle.textContent = reason === "self" ? "咬到自己了" : "撞到墙了";
    againLabel.textContent = "再来一局";
    overlay.dataset.result = "";

    if (didBeatBest && score > 0) {
      overMessage.textContent = "刷新了本地最佳纪录，漂亮的一局！";
    } else if (score === 0) {
      overMessage.textContent = "还没吃到果实呢，再试一次吧。";
    } else {
      overMessage.textContent = "离最佳纪录只差一点，再来一局吧。";
    }
    recordBadge.hidden = !didBeatBest;
    showOverlay("over");
  }

  function showWinOverlay() {
    finalScore.textContent = pad3(score);
    finalBest.textContent = pad3(best);
    overKicker.textContent = "PERFECT";
    overTitle.textContent = "通关成功！";
    overMessage.textContent = "你把整个棋盘都占满了，真正的贪吃蛇大师。";
    againLabel.textContent = "再玩一局";
    recordBadge.hidden = !didBeatBest;
    overlay.dataset.result = "win";
    showOverlay("over");
  }

  function triggerShake() {
    if (reduceMotion) return;
    boardFrame.classList.remove("is-shaking");
    void boardFrame.offsetWidth;
    boardFrame.classList.add("is-shaking");
  }

  function setDifficulty(key) {
    if (Object.prototype.hasOwnProperty.call(DIFFICULTIES, key) && key !== difficulty) {
      difficulty = key;
      writeStorage(STORAGE.difficulty, key);
      syncDifficultyUI();
      tickMs = computeTick();
      if (status === "running") {
        accumulator = Math.min(accumulator, tickMs);
      }
      updateHud();
      playSound("click");
    }
    restoreFocus();
  }

  function toggleSound() {
    soundOn = !soundOn;
    writeStorage(STORAGE.sound, soundOn ? "on" : "off");
    syncSoundUI();
    if (soundOn) {
      playSound("click");
    }
    restoreFocus();
  }

  function handlePlayPauseButton() {
    if (status === "running") {
      pauseGame();
    } else if (status === "paused") {
      resumeGame();
    } else {
      startGame();
    }
  }

  /* ------------------------------------------------------------------------ */
  /* Sound                                                                    */
  /* ------------------------------------------------------------------------ */

  function getAudio() {
    if (!soundOn) return null;
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return null;
    if (!audioCtx) {
      try {
        audioCtx = new AudioCtor();
      } catch {
        audioCtx = null;
      }
    }
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function tone(freq, duration, options = {}) {
    const { type = "sine", volume = 0.035, endFreq = null, delay = 0 } = options;
    const audio = getAudio();
    if (!audio) return;
    try {
      const start = audio.currentTime + delay;
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, start);
      if (endFreq) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(1, endFreq), start + duration);
      }
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(volume, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      osc.connect(gain);
      gain.connect(audio.destination);
      osc.start(start);
      osc.stop(start + duration + 0.03);
    } catch {
      /* Audio is a nicety; never let it interrupt the game. */
    }
  }

  function playSound(name) {
    if (!soundOn) return;
    switch (name) {
      case "start":
        tone(392, 0.1, { type: "triangle", volume: 0.035 });
        tone(523.25, 0.1, { type: "triangle", volume: 0.035, delay: 0.09 });
        tone(659.25, 0.16, { type: "triangle", volume: 0.04, delay: 0.18 });
        break;
      case "eat":
        tone(620, 0.085, { type: "triangle", volume: 0.045, endFreq: 880 });
        break;
      case "bonus":
        tone(659.25, 0.08, { type: "triangle", volume: 0.04 });
        tone(880, 0.08, { type: "triangle", volume: 0.04, delay: 0.07 });
        tone(1318.5, 0.18, { type: "triangle", volume: 0.045, delay: 0.14 });
        break;
      case "pause":
        tone(520, 0.1, { type: "sine", volume: 0.035, endFreq: 390 });
        break;
      case "resume":
        tone(390, 0.1, { type: "sine", volume: 0.035, endFreq: 520 });
        break;
      case "die":
        tone(330, 0.18, { type: "sawtooth", volume: 0.035, endFreq: 196 });
        tone(196, 0.3, { type: "sawtooth", volume: 0.03, endFreq: 82, delay: 0.15 });
        break;
      case "win":
        [523.25, 659.25, 783.99, 1046.5].forEach((freq, index) => {
          tone(freq, 0.2, { type: "triangle", volume: 0.04, delay: index * 0.11 });
        });
        break;
      case "click":
        tone(720, 0.045, { type: "sine", volume: 0.022 });
        break;
      default:
        break;
    }
  }

  /* ------------------------------------------------------------------------ */
  /* Input                                                                    */
  /* ------------------------------------------------------------------------ */

  function onKeyDown(event) {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    const key = event.code || event.key;
    const interactive = isInteractiveTarget(event.target);

    // Let a focused button handle its own Enter / Space activation.
    if (interactive && (key === "Enter" || key === "NumpadEnter" || key === "Space")) {
      return;
    }

    const dirInput = KEY_TO_DIR[key];
    if (dirInput) {
      event.preventDefault();
      handleDirectionInput(dirInput);
      return;
    }

    if (key === "Space") {
      event.preventDefault();
      if (status === "running") {
        pauseGame();
      } else if (status === "paused") {
        resumeGame();
      } else {
        startGame();
      }
      return;
    }

    if (key === "Enter" || key === "NumpadEnter") {
      event.preventDefault();
      if (status === "paused") {
        resumeGame();
      } else if (status !== "running") {
        startGame();
      }
      return;
    }

    if (key === "KeyP" || key === "Escape") {
      if (status === "running") {
        event.preventDefault();
        pauseGame();
      } else if (status === "paused") {
        event.preventDefault();
        resumeGame();
      }
      return;
    }

    if (key === "KeyR") {
      if (status !== "running") {
        event.preventDefault();
        startGame();
      }
      return;
    }

    if (key === "KeyM") {
      event.preventDefault();
      toggleSound();
    }
  }

  function bindEvents() {
    window.addEventListener("keydown", onKeyDown);

    soundBtn.addEventListener("click", toggleSound);

    for (const button of modeButtons) {
      button.addEventListener("click", () => setDifficulty(button.dataset.difficulty));
    }

    startBtn.addEventListener("click", () => startGame());
    resumeBtn.addEventListener("click", () => resumeGame());
    restartBtn.addEventListener("click", () => startGame());
    againBtn.addEventListener("click", () => startGame());
    playPauseBtn.addEventListener("click", handlePlayPauseButton);

    for (const button of padButtons) {
      const direction = DIRS[button.dataset.dir];
      button.addEventListener("pointerdown", (event) => {
        event.preventDefault();
        handleDirectionInput(direction);
        button.classList.add("is-pressed");
        window.setTimeout(() => button.classList.remove("is-pressed"), 110);
      });
      button.addEventListener("click", (event) => {
        // Keyboard activation fires a click with detail === 0.
        if (event.detail === 0) handleDirectionInput(direction);
      });
    }

    boardScreen.addEventListener("pointerdown", (event) => {
      if (status !== "running") return;
      if (event.target instanceof Element && event.target.closest(".overlay")) return;
      swipeStart = { id: event.pointerId, x: event.clientX, y: event.clientY };
      try {
        boardScreen.setPointerCapture(event.pointerId);
      } catch {
        /* Pointer capture is optional. */
      }
    });

    boardScreen.addEventListener("pointerup", (event) => {
      if (!swipeStart || event.pointerId !== swipeStart.id) return;
      const dx = event.clientX - swipeStart.x;
      const dy = event.clientY - swipeStart.y;
      swipeStart = null;
      if (status !== "running") return;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 22) return;
      if (Math.abs(dx) > Math.abs(dy)) {
        handleDirectionInput({ x: dx > 0 ? 1 : -1, y: 0 });
      } else {
        handleDirectionInput({ x: 0, y: dy > 0 ? 1 : -1 });
      }
    });

    boardScreen.addEventListener("pointercancel", () => {
      swipeStart = null;
    });

    boardFrame.addEventListener("animationend", () => {
      boardFrame.classList.remove("is-shaking");
    });

    document.addEventListener("visibilitychange", () => {
      if (document.hidden && status === "running") {
        pauseGame();
      }
    });

    // Clicking the browser chrome or switching apps should not cost a run.
    window.addEventListener("blur", () => {
      if (status === "running") {
        pauseGame();
      }
    });

    window.addEventListener("resize", resizeCanvas);
    if ("ResizeObserver" in window) {
      const observer = new ResizeObserver(resizeCanvas);
      observer.observe(boardScreen);
    }
  }

  /* ------------------------------------------------------------------------ */
  /* Canvas rendering                                                         */
  /* ------------------------------------------------------------------------ */

  function resizeCanvas() {
    const rect = canvas.getBoundingClientRect();
    const cssSize = Math.max(1, Math.min(rect.width, rect.height));
    const nextDpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const pixelSize = Math.max(1, Math.round(cssSize * nextDpr));
    if (canvas.width !== pixelSize || canvas.height !== pixelSize) {
      canvas.width = pixelSize;
      canvas.height = pixelSize;
    }
    viewSize = cssSize;
    dpr = nextDpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw();
  }

  function roundedRect(x, y, w, h, radius) {
    const r = Math.min(radius, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawBoard() {
    const size = viewSize;
    const cell = size / GRID;

    ctx.fillStyle = "#08110c";
    ctx.fillRect(0, 0, size, size);

    const glow = ctx.createRadialGradient(
      size * 0.5,
      size * 0.44,
      0,
      size * 0.5,
      size * 0.5,
      size * 0.72
    );
    glow.addColorStop(0, "rgba(72, 122, 85, 0.27)");
    glow.addColorStop(0.55, "rgba(31, 64, 44, 0.12)");
    glow.addColorStop(1, "rgba(5, 10, 7, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, size, size);

    // Subtle checkerboard to give the board some texture without hurting clarity.
    ctx.fillStyle = "rgba(210, 255, 170, 0.018)";
    for (let y = 0; y < GRID; y += 1) {
      for (let x = y % 2; x < GRID; x += 2) {
        ctx.fillRect(x * cell, y * cell, cell, cell);
      }
    }

    ctx.strokeStyle = "rgba(207, 250, 178, 0.045)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 1; i < GRID; i += 1) {
      const p = Math.round(i * cell) + 0.5;
      ctx.moveTo(p, 0);
      ctx.lineTo(p, size);
      ctx.moveTo(0, p);
      ctx.lineTo(size, p);
    }
    ctx.stroke();
  }

  function drawFood() {
    if (!food) return;
    const cell = viewSize / GRID;
    const cx = (food.x + 0.5) * cell;
    const cy = (food.y + 0.5) * cell;
    const pulse = reduceMotion ? 1 : 1 + 0.07 * Math.sin(pulseTime * 5.2);
    const radius = cell * 0.33 * pulse;

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, cell * 0.45, 0, TAU);
    ctx.strokeStyle = "rgba(255, 118, 91, 0.24)";
    ctx.lineWidth = Math.max(1, cell * 0.05);
    ctx.stroke();

    ctx.shadowColor = "rgba(255, 108, 80, 0.9)";
    ctx.shadowBlur = cell * 1.05;
    const grad = ctx.createRadialGradient(
      cx - radius * 0.35,
      cy - radius * 0.4,
      radius * 0.12,
      cx,
      cy,
      radius
    );
    grad.addColorStop(0, "#ffe0ca");
    grad.addColorStop(0.38, "#ff9b7b");
    grad.addColorStop(1, "#ff5a40");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, TAU);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.fillStyle = "rgba(255, 255, 255, 0.55)";
    ctx.beginPath();
    ctx.ellipse(cx - radius * 0.32, cy - radius * 0.38, radius * 0.22, radius * 0.14, -0.65, 0, TAU);
    ctx.fill();

    ctx.fillStyle = "#b6ef69";
    ctx.beginPath();
    ctx.ellipse(cx + radius * 0.24, cy - radius * 0.95, radius * 0.3, radius * 0.14, -0.55, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  function drawBonus() {
    if (!bonus) return;
    const cell = viewSize / GRID;
    const cx = (bonus.x + 0.5) * cell;
    const cy = (bonus.y + 0.5) * cell;
    const fraction = clamp(bonus.remaining / BONUS_DURATION, 0, 1);
    const urgent = bonus.remaining < 2000;
    const blink = urgent && !reduceMotion ? 0.72 + 0.28 * Math.sin(pulseTime * 15) : 1;

    ctx.save();
    ctx.lineWidth = Math.max(1.5, cell * 0.065);
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.arc(cx, cy, cell * 0.43, 0, TAU);
    ctx.strokeStyle = "rgba(255, 209, 102, 0.16)";
    ctx.stroke();

    if (fraction > 0) {
      ctx.beginPath();
      ctx.arc(cx, cy, cell * 0.43, -Math.PI / 2, -Math.PI / 2 + TAU * fraction);
      ctx.strokeStyle = urgent ? "#ff8666" : "#ffd166";
      ctx.shadowColor = urgent ? "rgba(255, 111, 89, 0.8)" : "rgba(255, 209, 102, 0.8)";
      ctx.shadowBlur = cell * 0.5;
      ctx.stroke();
    }
    ctx.restore();

    const rotation = reduceMotion ? 0 : pulseTime * 1.5;
    const outer = cell * 0.3 * (reduceMotion ? 1 : 1 + 0.05 * Math.sin(pulseTime * 7));
    const inner = outer * 0.42;

    ctx.save();
    ctx.globalAlpha = blink;
    ctx.translate(cx, cy);
    ctx.rotate(rotation);
    ctx.shadowColor = "rgba(255, 194, 71, 0.95)";
    ctx.shadowBlur = cell * 0.85;
    const gold = ctx.createLinearGradient(0, -outer, 0, outer);
    gold.addColorStop(0, "#fff8cf");
    gold.addColorStop(0.45, "#ffd76a");
    gold.addColorStop(1, "#ffab24");
    ctx.fillStyle = gold;
    ctx.beginPath();
    for (let i = 0; i < 8; i += 1) {
      const radius = i % 2 === 0 ? outer : inner;
      const angle = -Math.PI / 2 + i * (Math.PI / 4);
      const px = Math.cos(angle) * radius;
      const py = Math.sin(angle) * radius;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.globalAlpha = blink;
    ctx.fillStyle = "rgba(255, 255, 255, 0.9)";
    ctx.beginPath();
    ctx.arc(cx, cy, cell * 0.055, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  function drawSnake() {
    const cell = viewSize / GRID;
    const dead = status === "over";
    const count = snake.length;
    const bodyStart = dead ? [255, 138, 110] : [209, 255, 121];
    const bodyEnd = dead ? [149, 57, 46] : [83, 225, 172];
    const headColor = dead ? [255, 178, 156] : [224, 255, 154];

    // Tail first so the head sits on top.
    for (let i = count - 1; i >= 0; i -= 1) {
      const segment = snake[i];
      const t = count > 1 ? i / (count - 1) : 0;
      const isHead = i === 0;
      const taper = isHead ? 0 : t * 0.03;
      const pad = cell * ((isHead ? 0.028 : 0.065) + taper);
      const x = segment.x * cell + pad;
      const y = segment.y * cell + pad;
      const w = cell - pad * 2;
      const radius = w * (isHead ? 0.34 : 0.3);
      const color = isHead ? headColor : mixRgb(bodyStart, bodyEnd, t);

      ctx.save();
      if (isHead) {
        ctx.shadowColor = dead ? "rgba(255, 111, 89, 0.6)" : "rgba(200, 245, 96, 0.65)";
        ctx.shadowBlur = cell * 0.65;
      }
      const grad = ctx.createLinearGradient(0, y, 0, y + w);
      if (dead) {
        grad.addColorStop(0, rgb([Math.min(255, color[0] + 18), Math.min(255, color[1] + 18), Math.min(255, color[2] + 18)]));
        grad.addColorStop(1, rgb([Math.max(0, color[0] - 14), Math.max(0, color[1] - 14), Math.max(0, color[2] - 14)]));
      } else {
        grad.addColorStop(0, rgb([Math.min(255, color[0] + 16), Math.min(255, color[1] + 12), Math.min(255, color[2] + 22)]));
        grad.addColorStop(0.55, rgb(color));
        grad.addColorStop(1, rgb([Math.max(0, color[0] - 22), Math.max(0, color[1] - 20), Math.max(0, color[2] - 6)]));
      }
      ctx.fillStyle = grad;
      roundedRect(x, y, w, w, radius);
      ctx.fill();
      ctx.restore();
    }

    if (count === 0) return;

    // Eyes / X-eyes on the head.
    const head = snake[0];
    const cx = (head.x + 0.5) * cell;
    const cy = (head.y + 0.5) * cell;
    const forward = cell * 0.155;
    const side = cell * 0.195;
    const eyeR = cell * 0.105;
    const perpX = -dir.y;
    const perpY = dir.x;
    const ex = cx + dir.x * forward;
    const ey = cy + dir.y * forward;

    ctx.save();
    ctx.fillStyle = "#0a140d";
    ctx.strokeStyle = "#0a140d";
    ctx.lineCap = "round";
    for (const sign of [-1, 1]) {
      const px = ex + perpX * side * sign;
      const py = ey + perpY * side * sign;
      if (dead) {
        const r = eyeR * 0.9;
        ctx.lineWidth = Math.max(1.4, cell * 0.065);
        ctx.beginPath();
        ctx.moveTo(px - r, py - r);
        ctx.lineTo(px + r, py + r);
        ctx.moveTo(px + r, py - r);
        ctx.lineTo(px - r, py + r);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(px, py, eyeR, 0, TAU);
        ctx.fill();
        ctx.fillStyle = "rgba(255, 255, 235, 0.85)";
        ctx.beginPath();
        ctx.arc(px - eyeR * 0.28, py - eyeR * 0.32, eyeR * 0.32, 0, TAU);
        ctx.fill();
        ctx.fillStyle = "#0a140d";
      }
    }
    ctx.restore();
  }

  function spawnBurst(x, y, colors, count, speed) {
    if (reduceMotion) return;
    for (let i = 0; i < count; i += 1) {
      const angle = Math.random() * TAU;
      const velocity = speed * (0.35 + Math.random() * 0.85);
      const life = 0.36 + Math.random() * 0.34;
      particles.push({
        x,
        y,
        vx: Math.cos(angle) * velocity,
        vy: Math.sin(angle) * velocity - 0.8,
        life,
        maxLife: life,
        size: 0.06 + Math.random() * 0.075,
        color: colors[Math.floor(Math.random() * colors.length)],
      });
    }
    if (particles.length > 140) {
      particles.splice(0, particles.length - 140);
    }
  }

  function updateEffects(dt) {
    for (let i = particles.length - 1; i >= 0; i -= 1) {
      const particle = particles[i];
      particle.life -= dt;
      if (particle.life <= 0) {
        particles.splice(i, 1);
        continue;
      }
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
      particle.vy += 4.2 * dt;
    }

    for (let i = floaters.length - 1; i >= 0; i -= 1) {
      const floater = floaters[i];
      floater.life -= dt;
      if (floater.life <= 0) {
        floaters.splice(i, 1);
        continue;
      }
      floater.y -= dt * 0.85;
    }
  }

  function drawEffects() {
    const cell = viewSize / GRID;

    for (const particle of particles) {
      const alpha = clamp(particle.life / particle.maxLife, 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = particle.color;
      ctx.beginPath();
      ctx.arc(
        particle.x * cell,
        particle.y * cell,
        Math.max(0.6, particle.size * cell * (0.5 + alpha * 0.5)),
        0,
        TAU
      );
      ctx.fill();
      ctx.restore();
    }

    for (const floater of floaters) {
      const progress = 1 - floater.life / floater.maxLife;
      const alpha = progress < 0.7 ? 1 : clamp((1 - progress) / 0.3, 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = `800 ${Math.max(12, cell * 0.72)}px "Bahnschrift", "Segoe UI", "Microsoft YaHei", sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineWidth = Math.max(2, cell * 0.16);
      ctx.strokeStyle = "rgba(6, 12, 8, 0.85)";
      ctx.strokeText(floater.text, floater.x * cell, floater.y * cell);
      ctx.fillStyle = floater.color;
      ctx.fillText(floater.text, floater.x * cell, floater.y * cell);
      ctx.restore();
    }
  }

  function draw() {
    if (!viewSize) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawBoard();
    drawFood();
    drawBonus();
    drawSnake();
    drawEffects();
  }

  /* ------------------------------------------------------------------------ */
  /* Main loop                                                                */
  /* ------------------------------------------------------------------------ */

  function frame(now) {
    const rawDelta = lastFrame ? now - lastFrame : 16;
    const dt = clamp(rawDelta, 0, 120);
    lastFrame = now;

    if (status !== "paused") {
      pulseTime += dt / 1000;
    }

    if (status === "running") {
      if (bonus) {
        bonus.remaining -= dt;
        if (bonus.remaining <= 0) {
          bonus = null;
        }
      }

      accumulator += dt;
      let steps = 0;
      while (status === "running" && accumulator >= tickMs && steps < 5) {
        accumulator -= tickMs;
        step();
        steps += 1;
      }
      if (status !== "running") {
        accumulator = 0;
      }
    }

    updateEffects(dt / 1000);
    draw();
    window.requestAnimationFrame(frame);
  }

  /* ------------------------------------------------------------------------ */
  /* Init                                                                     */
  /* ------------------------------------------------------------------------ */

  function init() {
    syncSoundUI();
    syncDifficultyUI();
    resetIdleState();
    showOverlay("start");
    bindEvents();
    resizeCanvas();
    window.requestAnimationFrame(frame);
  }

  // Small read-only hook for debugging and automated checks.
  window.snakeGame = Object.freeze({
    getState() {
      return {
        status,
        score,
        best,
        length: snake.length,
        foodCount,
        difficulty,
        tickMs,
        level: getLevel(),
        grid: GRID,
        bonusDuration: BONUS_DURATION,
        snake: snake.map((segment) => ({ x: segment.x, y: segment.y })),
        dir: { x: dir.x, y: dir.y },
        queue: dirQueue.map((item) => ({ x: item.x, y: item.y })),
        food: food ? { x: food.x, y: food.y } : null,
        bonus: bonus ? { x: bonus.x, y: bonus.y, remaining: bonus.remaining } : null,
      };
    },
  });

  init();
})();
