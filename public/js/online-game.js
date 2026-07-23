/**
 * 在线对弈入口：Supabase Realtime Broadcast 同步 + 多局制 + 积分
 */
import { supabase } from './supabase-client.js';
import { getCurrentPlayer, addScore } from './score.js';

// ============ 常量 ============
const N = 19;
const CANVAS = 760;
const MARGIN = 38;
const GRID = (CANVAS - MARGIN * 2) / (N - 1);
const STAR_POINTS = [3, 9, 15];

// ============ DOM ============
const canvas = document.getElementById('board');
const ctx = canvas.getContext('2d');
const roomInfo = document.getElementById('roomInfo');
const blackWinsEl = document.getElementById('blackWins');
const whiteWinsEl = document.getElementById('whiteWins');
const roundDisplay = document.getElementById('roundDisplay');
const rowBlack = document.getElementById('rowBlack');
const rowWhite = document.getElementById('rowWhite');
const blackName = document.getElementById('blackName');
const whiteName = document.getElementById('whiteName');
const blackState = document.getElementById('blackState');
const whiteState = document.getElementById('whiteState');
const stepsEl = document.getElementById('steps');
const timerEl = document.getElementById('timer');
const tipMain = document.getElementById('tipMain');
const roundsTarget = document.getElementById('roundsTarget');
const winOverlay = document.getElementById('winOverlay');
const winEmoji = document.getElementById('winEmoji');
const winTitle = document.getElementById('winTitle');
const winSub = document.getElementById('winSub');
const winNextBtn = document.getElementById('winNextBtn');
const undoBtn = document.getElementById('undoBtn');
const surrenderBtn = document.getElementById('surrenderBtn');
const undoOverlay = document.getElementById('undoOverlay');
const undoAccept = document.getElementById('undoAccept');
const undoReject = document.getElementById('undoReject');
const matchEndOverlay = document.getElementById('matchEndOverlay');
const matchEndTitle = document.getElementById('matchEndTitle');
const matchEndMsg = document.getElementById('matchEndMsg');
const matchEndBtn = document.getElementById('matchEndBtn');
const toast = document.getElementById('toast');

// ============ 状态 ============
let player = null;
let roomId = '';
let myColor = 0; // 1=黑 2=白
let board = emptyBoard();
let turn = 1;
let winner = 0;
let winLine = null;
let lastMove = null;
let history = [];
let startedAt = null;
let timerInterval = null;
let hoverCell = null;
let channel = null;
let roomData = null;
let blackWins = 0;
let whiteWins = 0;
let currentRound = 1;
let targetRounds = 3;
let matchOver = false;

const drops = [];
const DROP_MS = 260;

function emptyBoard() {
  return Array.from({ length: N }, () => new Array(N).fill(0));
}

function showToast(msg, type = '') {
  toast.textContent = msg;
  toast.className = 'toast show ' + type;
  setTimeout(() => { toast.className = 'toast'; }, 2500);
}

// ============ 初始化 ============
async function init() {
  const url = new URL(location.href);
  roomId = (url.searchParams.get('room') || '').trim();
  if (!roomId) { location.href = 'rooms.html'; return; }

  roomInfo.textContent = `房间号：${roomId}`;

  player = await getCurrentPlayer();
  if (!player) { showToast('请先登录', 'error'); setTimeout(() => location.href = 'index.html', 1000); return; }

  // 加载房间数据
  const { data: room } = await supabase.from('rooms').select('*').eq('id', roomId).single();
  if (!room) { showToast('房间不存在', 'error'); setTimeout(() => location.href = 'rooms.html', 1000); return; }

  roomData = room;
  targetRounds = room.rounds || 3;
  blackWins = room.black_wins || 0;
  whiteWins = room.white_wins || 0;
  currentRound = room.current_round || 1;

  roundsTarget.textContent = targetRounds === 0 ? '无限模式' : `目标：先赢 ${targetRounds} 局`;
  blackName.textContent = room.black_name || '等待加入...';
  whiteName.textContent = room.white_name || '等待加入...';

  // 判断我的颜色（优先用 ID 匹配，其次用昵称）
  if (room.black_id === player.id || room.black_name === player.nickname) myColor = 1;
  else if (room.white_id === player.id || room.white_name === player.nickname) myColor = 2;
  else {
    // 可能是通过 URL 直接进入的房主
    myColor = 1;
  }

  // 恢复棋盘状态
  if (room.game_state && room.game_state.board) {
    restoreState(room.game_state);
  }

  updateScoreUI();
  updateTurnUI();

  // 建立 Realtime 通道
  connectChannel();
  startTimer();
  draw();
}

// ============ Realtime 连接 ============
function connectChannel() {
  channel = supabase.channel(`room:${roomId}`);

  // 接收落子
  channel.on('broadcast', { event: 'move' }, ({ payload }) => {
    if (payload.from === player.id) return; // 忽略自己的
    applyMove(payload.x, payload.y, payload.color);
  });

  // 接收悔棋请求
  channel.on('broadcast', { event: 'undo_request' }, ({ payload }) => {
    if (payload.from === player.id) return;
    undoOverlay.classList.add('active');
  });

  // 接收悔棋执行
  channel.on('broadcast', { event: 'undo_exec' }, ({ payload }) => {
    if (payload.from === player.id) return;
    executeUndo();
    showToast('对方同意了悔棋');
  });

  // 接收悔棋拒绝
  channel.on('broadcast', { event: 'undo_reject' }, ({ payload }) => {
    if (payload.from === player.id) return;
    showToast('对方拒绝了悔棋请求');
  });

  // 接收认输
  channel.on('broadcast', { event: 'surrender' }, ({ payload }) => {
    if (payload.from === player.id) return;
    handleSurrender(payload.color);
  });

  // 接收下一局
  channel.on('broadcast', { event: 'next_round' }, ({ payload }) => {
    if (payload.from === player.id) return;
    startNextRound();
  });

  // Presence（在线状态）
  channel.on('presence', { event: 'join' }, ({ newPresences }) => {
    // 只有对手加入时才提示（排除自己）
    if (newPresences && newPresences.some(p => p.user !== player.id)) {
      tipMain.textContent = '对手已连接';
    }
  });
  channel.on('presence', { event: 'leave' }, ({ leftPresences }) => {
    if (leftPresences && leftPresences.some(p => p.user !== player.id)) {
      if (!matchOver) tipMain.textContent = '对手已断开连接...';
    }
  });

  channel.subscribe(async (status) => {
    if (status === 'SUBSCRIBED') {
      await channel.track({ user: player.id, name: player.nickname });
    }
  });
}

// ============ 落子 ============
canvas.addEventListener('click', (e) => {
  if (winner !== 0 || matchOver) return;
  if (turn !== myColor) { showToast('还没轮到你', ''); return; }
  if (!roomData.black_name || !roomData.white_name) { showToast('等待对手加入', ''); return; }

  const rect = canvas.getBoundingClientRect();
  const scale = CANVAS / rect.width;
  const mx = (e.clientX - rect.left) * scale;
  const my = (e.clientY - rect.top) * scale;
  const x = Math.round((mx - MARGIN) / GRID);
  const y = Math.round((my - MARGIN) / GRID);

  if (x < 0 || x >= N || y < 0 || y >= N) return;
  if (board[y][x] !== 0) return;

  // 本地执行
  applyMove(x, y, myColor);

  // 广播给对手
  channel.send({
    type: 'broadcast',
    event: 'move',
    payload: { x, y, color: myColor, from: player.id },
  });

  // 持久化到数据库
  saveGameState();
});

function applyMove(x, y, color) {
  board[y][x] = color;
  lastMove = { x, y };
  history.push({ x, y, color });
  drops.push({ x, y, start: performance.now() });

  if (startedAt === null) startedAt = Date.now();

  const line = getWinLine(board, x, y, color);
  if (line) {
    winner = color;
    winLine = line;
    handleRoundEnd(color);
  } else {
    turn = turn === 1 ? 2 : 1;
  }

  updateTurnUI();
  requestAnimationFrame(draw);
}

// ============ 回合结束 ============
function handleRoundEnd(winColor) {
  if (winColor === 1) blackWins++;
  else whiteWins++;

  updateScoreUI();
  saveRoundScore();

  const iWon = winColor === myColor;
  winEmoji.textContent = iWon ? '🏆' : '😔';
  winTitle.textContent = winColor === 1 ? '黑方获胜!' : '白方获胜!';
  winSub.textContent = `第 ${currentRound} 局结束 · 比分 ${blackWins} : ${whiteWins}`;

  // 检查比赛是否结束
  if (targetRounds > 0 && (blackWins >= targetRounds || whiteWins >= targetRounds)) {
    winNextBtn.textContent = '查看结果';
    winNextBtn.onclick = () => showMatchEnd();
  } else {
    winNextBtn.textContent = '下一局';
    winNextBtn.onclick = () => {
      winOverlay.classList.add('hidden');
      startNextRound();
      channel.send({ type: 'broadcast', event: 'next_round', payload: { from: player.id } });
    };
  }

  winOverlay.classList.remove('hidden');
}

function startNextRound() {
  currentRound++;
  board = emptyBoard();
  turn = 1;
  winner = 0;
  winLine = null;
  lastMove = null;
  history = [];
  startedAt = null;
  drops.length = 0;
  winOverlay.classList.add('hidden');
  timerEl.textContent = '00:00';
  roundDisplay.textContent = currentRound;
  updateTurnUI();
  saveGameState();
  draw();
  tipMain.textContent = `第 ${currentRound} 局开始`;
}

function showMatchEnd() {
  winOverlay.classList.add('hidden');
  matchOver = true;

  const blackWon = blackWins > whiteWins;
  const iWon = (blackWon && myColor === 1) || (!blackWon && myColor === 2);

  matchEndTitle.textContent = iWon ? '🎉 你赢了!' : '比赛结束';
  matchEndMsg.textContent = `最终比分 ${blackWins} : ${whiteWins}，${blackWon ? '黑方' : '白方'}获得比赛胜利！`;
  matchEndOverlay.classList.add('active');

  // 加分
  if (iWon) addScore(true);

  // 更新房间状态
  supabase.from('rooms').update({ status: 'finished' }).eq('id', roomId);
}

// ============ 认输 ============
surrenderBtn.addEventListener('click', () => {
  if (matchOver || winner !== 0) return;
  channel.send({ type: 'broadcast', event: 'surrender', payload: { color: myColor, from: player.id } });
  handleSurrender(myColor);
});

function handleSurrender(loserColor) {
  const winColor = loserColor === 1 ? 2 : 1;
  winner = winColor;
  tipMain.textContent = `${loserColor === 1 ? '黑方' : '白方'}认输`;
  handleRoundEnd(winColor);
}

// ============ 悔棋 ============
undoBtn.addEventListener('click', () => {
  if (history.length === 0 || winner !== 0 || matchOver) return;
  const last = history[history.length - 1];
  if (last.color !== myColor) { showToast('只能悔自己的最后一手', ''); return; }

  channel.send({ type: 'broadcast', event: 'undo_request', payload: { from: player.id } });
  showToast('已发送悔棋请求，等待对方确认...');
});

undoAccept.addEventListener('click', () => {
  undoOverlay.classList.remove('active');
  executeUndo();
  channel.send({ type: 'broadcast', event: 'undo_exec', payload: { from: player.id } });
});

undoReject.addEventListener('click', () => {
  undoOverlay.classList.remove('active');
  channel.send({ type: 'broadcast', event: 'undo_reject', payload: { from: player.id } });
});

function executeUndo() {
  if (history.length === 0) return;
  const last = history.pop();
  board[last.y][last.x] = 0;
  winner = 0;
  winLine = null;
  turn = last.color;
  lastMove = history.length ? history[history.length - 1] : null;
  if (history.length === 0) { startedAt = null; timerEl.textContent = '00:00'; }
  updateTurnUI();
  saveGameState();
  draw();
}

// ============ 持久化 ============
function saveGameState() {
  const state = {
    board, turn, winner, winLine, lastMove,
    history: history.slice(-50), // 只存最近50步
    startedAt, currentRound,
  };
  supabase.from('rooms').update({ game_state: state }).eq('id', roomId);
}

function saveRoundScore() {
  supabase.from('rooms').update({
    black_wins: blackWins,
    white_wins: whiteWins,
    current_round: currentRound,
  }).eq('id', roomId);
}

function restoreState(state) {
  board = state.board || emptyBoard();
  turn = state.turn || 1;
  winner = state.winner || 0;
  winLine = state.winLine || null;
  lastMove = state.lastMove || null;
  history = state.history || [];
  startedAt = state.startedAt || null;
  currentRound = state.currentRound || 1;
  roundDisplay.textContent = currentRound;
}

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
function updateTurnUI() {
  stepsEl.textContent = history.length;
  rowBlack.classList.toggle('active-turn', turn === 1 && winner === 0);
  rowWhite.classList.toggle('active-turn', turn === 2 && winner === 0);
  blackState.textContent = winner === 1 ? '🏆' : (turn === 1 ? '▶' : '');
  whiteState.textContent = winner === 2 ? '🏆' : (turn === 2 ? '▶' : '');

  if (winner === 0 && roomData.black_name && roomData.white_name) {
    tipMain.textContent = turn === myColor ? '轮到你落子' : '等待对方落子...';
  }
}

function updateScoreUI() {
  blackWinsEl.textContent = blackWins;
  whiteWinsEl.textContent = whiteWins;
  roundDisplay.textContent = currentRound;
}

// ============ 计时器 ============
function startTimer() {
  timerInterval = setInterval(() => {
    if (!startedAt || winner !== 0) return;
    const elapsed = Math.floor((Date.now() - startedAt) / 1000);
    const mm = String(Math.floor(elapsed / 60)).padStart(2, '0');
    const ss = String(elapsed % 60).padStart(2, '0');
    timerEl.textContent = `${mm}:${ss}`;
  }, 1000);
}

// ============ 渲染 ============
canvas.addEventListener('mousemove', (e) => {
  const rect = canvas.getBoundingClientRect();
  const scale = CANVAS / rect.width;
  const mx = (e.clientX - rect.left) * scale;
  const my = (e.clientY - rect.top) * scale;
  const x = Math.round((mx - MARGIN) / GRID);
  const y = Math.round((my - MARGIN) / GRID);
  hoverCell = (x >= 0 && x < N && y >= 0 && y < N) ? { x, y } : null;
  draw();
});
canvas.addEventListener('mouseleave', () => { hoverCell = null; draw(); });

function draw() {
  ctx.clearRect(0, 0, CANVAS, CANVAS);
  ctx.fillStyle = '#d4a853';
  ctx.fillRect(0, 0, CANVAS, CANVAS);

  ctx.strokeStyle = 'rgba(60, 40, 10, 0.6)';
  ctx.lineWidth = 1;
  for (let i = 0; i < N; i++) {
    const p = MARGIN + i * GRID;
    ctx.beginPath(); ctx.moveTo(MARGIN, p); ctx.lineTo(CANVAS - MARGIN, p); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(p, MARGIN); ctx.lineTo(p, CANVAS - MARGIN); ctx.stroke();
  }

  ctx.fillStyle = 'rgba(60, 40, 10, 0.8)';
  for (const r of STAR_POINTS) for (const c of STAR_POINTS) {
    ctx.beginPath(); ctx.arc(MARGIN + c * GRID, MARGIN + r * GRID, 4, 0, Math.PI * 2); ctx.fill();
  }

  if (hoverCell && winner === 0 && turn === myColor && board[hoverCell.y][hoverCell.x] === 0) {
    ctx.globalAlpha = 0.35;
    drawStone(MARGIN + hoverCell.x * GRID, MARGIN + hoverCell.y * GRID, myColor);
    ctx.globalAlpha = 1;
  }

  const now = performance.now();
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    if (board[y][x] === 0) continue;
    const px = MARGIN + x * GRID, py = MARGIN + y * GRID;
    const drop = drops.find(d => d.x === x && d.y === y);
    if (drop && now - drop.start < DROP_MS) {
      const ease = 1 - Math.pow(1 - (now - drop.start) / DROP_MS, 3);
      drawStone(px, py + (1 - ease) * -30, board[y][x]);
    } else {
      drawStone(px, py, board[y][x]);
    }
  }

  if (lastMove) {
    ctx.strokeStyle = '#e74c3c'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(MARGIN + lastMove.x * GRID, MARGIN + lastMove.y * GRID, GRID * 0.32, 0, Math.PI * 2); ctx.stroke();
  }

  if (winLine) {
    ctx.strokeStyle = 'rgba(231, 76, 60, 0.8)'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(MARGIN + winLine[0].x * GRID, MARGIN + winLine[0].y * GRID);
    ctx.lineTo(MARGIN + winLine[winLine.length - 1].x * GRID, MARGIN + winLine[winLine.length - 1].y * GRID);
    ctx.stroke();
  }

  if (drops.some(d => now - d.start < DROP_MS)) requestAnimationFrame(draw);
}

function drawStone(x, y, color) {
  const r = GRID * 0.42;
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
  const grad = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r);
  if (color === 1) { grad.addColorStop(0, '#555'); grad.addColorStop(1, '#111'); }
  else { grad.addColorStop(0, '#fff'); grad.addColorStop(1, '#ccc'); }
  ctx.fillStyle = grad; ctx.fill();
  ctx.strokeStyle = color === 1 ? 'rgba(0,0,0,0.5)' : 'rgba(0,0,0,0.2)';
  ctx.lineWidth = 1; ctx.stroke();
}

// ============ 离开 ============
matchEndBtn.addEventListener('click', () => { location.href = 'rooms.html'; });

window.addEventListener('beforeunload', () => {
  if (channel) { channel.untrack(); supabase.removeChannel(channel); }
  clearInterval(timerInterval);
});

// ============ 启动 ============
init();
