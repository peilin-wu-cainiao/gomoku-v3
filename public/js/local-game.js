/**
 * 本地双人五子棋逻辑
 * Canvas 渲染 + 落子 + 胜利判定 + 悔棋 + 重开 + 计时
 */
const N = 19;
const CANVAS = 760;
const MARGIN = 38;
const GRID = (CANVAS - MARGIN * 2) / (N - 1);
const STAR_POINTS = [3, 9, 15];

const canvas = document.getElementById('board');
const ctx = canvas.getContext('2d');
const stepsEl = document.getElementById('steps');
const timerEl = document.getElementById('timer');
const rowBlack = document.getElementById('rowBlack');
const rowWhite = document.getElementById('rowWhite');
const stateBlack = document.getElementById('stateBlack');
const stateWhite = document.getElementById('stateWhite');
const winOverlay = document.getElementById('winOverlay');
const winTitle = document.getElementById('winTitle');
const winSub = document.getElementById('winSub');
const winAgainBtn = document.getElementById('winAgainBtn');
const undoBtn = document.getElementById('undoBtn');
const restartBtn = document.getElementById('restartBtn');

// --- 游戏状态 ---
let board = emptyBoard();
let turn = 1; // 1=黑 2=白
let winner = 0;
let winLine = null;
let lastMove = null;
let history = [];
let startedAt = null;
let timerInterval = null;
let hoverCell = null;

// 落子动画
const drops = [];
const DROP_MS = 260;

function emptyBoard() {
  return Array.from({ length: N }, () => new Array(N).fill(0));
}

// ============ 渲染 ============
function draw() {
  ctx.clearRect(0, 0, CANVAS, CANVAS);

  // 棋盘底色
  ctx.fillStyle = '#d4a853';
  ctx.fillRect(0, 0, CANVAS, CANVAS);

  // 网格线
  ctx.strokeStyle = 'rgba(60, 40, 10, 0.6)';
  ctx.lineWidth = 1;
  for (let i = 0; i < N; i++) {
    const p = MARGIN + i * GRID;
    ctx.beginPath();
    ctx.moveTo(MARGIN, p);
    ctx.lineTo(CANVAS - MARGIN, p);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(p, MARGIN);
    ctx.lineTo(p, CANVAS - MARGIN);
    ctx.stroke();
  }

  // 星位
  ctx.fillStyle = 'rgba(60, 40, 10, 0.8)';
  for (const r of STAR_POINTS) {
    for (const c of STAR_POINTS) {
      ctx.beginPath();
      ctx.arc(MARGIN + c * GRID, MARGIN + r * GRID, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 悬停提示
  if (hoverCell && winner === 0 && board[hoverCell.y][hoverCell.x] === 0) {
    const hx = MARGIN + hoverCell.x * GRID;
    const hy = MARGIN + hoverCell.y * GRID;
    ctx.globalAlpha = 0.35;
    drawStone(hx, hy, turn);
    ctx.globalAlpha = 1;
  }

  // 棋子
  const now = performance.now();
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      if (board[y][x] === 0) continue;
      const px = MARGIN + x * GRID;
      const py = MARGIN + y * GRID;

      // 检查是否有下落动画
      const drop = drops.find(d => d.x === x && d.y === y);
      if (drop) {
        const elapsed = now - drop.start;
        if (elapsed < DROP_MS) {
          const progress = elapsed / DROP_MS;
          const ease = 1 - Math.pow(1 - progress, 3);
          const offsetY = (1 - ease) * -30;
          drawStone(px, py + offsetY, board[y][x]);
          continue;
        }
      }
      drawStone(px, py, board[y][x]);
    }
  }

  // 最后一手标记
  if (lastMove) {
    const lx = MARGIN + lastMove.x * GRID;
    const ly = MARGIN + lastMove.y * GRID;
    ctx.strokeStyle = '#e74c3c';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(lx, ly, GRID * 0.32, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 胜利连线高亮
  if (winLine) {
    ctx.strokeStyle = 'rgba(231, 76, 60, 0.8)';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    const first = winLine[0];
    const last = winLine[winLine.length - 1];
    ctx.moveTo(MARGIN + first.x * GRID, MARGIN + first.y * GRID);
    ctx.lineTo(MARGIN + last.x * GRID, MARGIN + last.y * GRID);
    ctx.stroke();
  }

  // 继续动画
  if (drops.some(d => now - d.start < DROP_MS)) {
    requestAnimationFrame(draw);
  }
}

function drawStone(x, y, color) {
  const r = GRID * 0.42;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  if (color === 1) {
    const grad = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r);
    grad.addColorStop(0, '#555');
    grad.addColorStop(1, '#111');
    ctx.fillStyle = grad;
  } else {
    const grad = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r);
    grad.addColorStop(0, '#fff');
    grad.addColorStop(1, '#ccc');
    ctx.fillStyle = grad;
  }
  ctx.fill();
  ctx.strokeStyle = color === 1 ? 'rgba(0,0,0,0.5)' : 'rgba(0,0,0,0.2)';
  ctx.lineWidth = 1;
  ctx.stroke();
}

// ============ 交互 ============
canvas.addEventListener('mousemove', (e) => {
  const rect = canvas.getBoundingClientRect();
  const scale = CANVAS / rect.width;
  const mx = (e.clientX - rect.left) * scale;
  const my = (e.clientY - rect.top) * scale;
  const x = Math.round((mx - MARGIN) / GRID);
  const y = Math.round((my - MARGIN) / GRID);
  if (x >= 0 && x < N && y >= 0 && y < N) {
    hoverCell = { x, y };
  } else {
    hoverCell = null;
  }
  draw();
});

canvas.addEventListener('mouseleave', () => {
  hoverCell = null;
  draw();
});

canvas.addEventListener('click', (e) => {
  if (winner !== 0) return;
  const rect = canvas.getBoundingClientRect();
  const scale = CANVAS / rect.width;
  const mx = (e.clientX - rect.left) * scale;
  const my = (e.clientY - rect.top) * scale;
  const x = Math.round((mx - MARGIN) / GRID);
  const y = Math.round((my - MARGIN) / GRID);

  if (x < 0 || x >= N || y < 0 || y >= N) return;
  if (board[y][x] !== 0) return;

  // 落子
  board[y][x] = turn;
  lastMove = { x, y };
  history.push({ x, y, color: turn });
  drops.push({ x, y, start: performance.now() });

  if (startedAt === null) {
    startedAt = Date.now();
    startTimer();
  }

  // 判定胜利
  const line = getWinLine(board, x, y, turn);
  if (line) {
    winner = turn;
    winLine = line;
    stopTimer();
    showWin();
  } else {
    turn = turn === 1 ? 2 : 1;
  }

  updateUI();
  requestAnimationFrame(draw);
});

// ============ 胜利判定 ============
function getWinLine(board, x, y, color) {
  const dirs = [[1, 0], [0, 1], [1, 1], [1, -1]];
  for (const [dx, dy] of dirs) {
    const line = [{ x, y }];
    for (let s = 1; s < 5; s++) {
      const nx = x + dx * s, ny = y + dy * s;
      if (nx < 0 || nx >= N || ny < 0 || ny >= N || board[ny][nx] !== color) break;
      line.push({ x: nx, y: ny });
    }
    for (let s = 1; s < 5; s++) {
      const nx = x - dx * s, ny = y - dy * s;
      if (nx < 0 || nx >= N || ny < 0 || ny >= N || board[ny][nx] !== color) break;
      line.unshift({ x: nx, y: ny });
    }
    if (line.length >= 5) return line;
  }
  return null;
}

// ============ UI 更新 ============
function updateUI() {
  stepsEl.textContent = history.length;
  rowBlack.classList.toggle('active-turn', turn === 1 && winner === 0);
  rowWhite.classList.toggle('active-turn', turn === 2 && winner === 0);
  stateBlack.textContent = winner === 1 ? '🏆 获胜' : (turn === 1 ? '▶ 落子' : '等待');
  stateWhite.textContent = winner === 2 ? '🏆 获胜' : (turn === 2 ? '▶ 落子' : '等待');
}

function showWin() {
  winTitle.textContent = winner === 1 ? '黑方获胜!' : '白方获胜!';
  winSub.textContent = `共 ${history.length} 手，用时 ${timerEl.textContent}`;
  winOverlay.classList.remove('hidden');
}

// ============ 计时器 ============
function startTimer() {
  timerInterval = setInterval(() => {
    if (!startedAt) return;
    const elapsed = Math.floor((Date.now() - startedAt) / 1000);
    const mm = String(Math.floor(elapsed / 60)).padStart(2, '0');
    const ss = String(elapsed % 60).padStart(2, '0');
    timerEl.textContent = `${mm}:${ss}`;
  }, 1000);
}

function stopTimer() {
  clearInterval(timerInterval);
  timerInterval = null;
}

// ============ 悔棋 ============
undoBtn.addEventListener('click', () => {
  if (history.length === 0 || winner !== 0) return;
  const last = history.pop();
  board[last.y][last.x] = 0;
  turn = last.color;
  lastMove = history.length ? history[history.length - 1] : null;
  if (history.length === 0) {
    startedAt = null;
    stopTimer();
    timerEl.textContent = '00:00';
  }
  updateUI();
  draw();
});

// ============ 重开 ============
function resetGame() {
  board = emptyBoard();
  turn = 1;
  winner = 0;
  winLine = null;
  lastMove = null;
  history = [];
  startedAt = null;
  drops.length = 0;
  stopTimer();
  timerEl.textContent = '00:00';
  winOverlay.classList.add('hidden');
  updateUI();
  draw();
}

restartBtn.addEventListener('click', resetGame);
winAgainBtn.addEventListener('click', resetGame);

// ============ 初始化 ============
updateUI();
draw();
