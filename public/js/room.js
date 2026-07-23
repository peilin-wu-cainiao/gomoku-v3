/**
 * 房间列表与管理：创建/加入/密码验证/实时列表
 */
import { supabase } from './supabase-client.js';
import { getCurrentPlayer } from './score.js';
import { startMatchmaking, stopMatchmaking } from './matchmaking.js';

// --- DOM ---
const roomList = document.getElementById('roomList');
const playerInfo = document.getElementById('playerInfo');
const createRoomBtn = document.getElementById('createRoomBtn');
const joinRoomBtn = document.getElementById('joinRoomBtn');
const matchBtn = document.getElementById('matchBtn');
const matchHint = document.getElementById('matchHint');
const toast = document.getElementById('toast');

// 创建房间弹窗
const createOverlay = document.getElementById('createOverlay');
const roundsSelect = document.getElementById('roundsSelect');
const roomIdInput = document.getElementById('roomIdInput');
const roomIdErr = document.getElementById('roomIdErr');
const roomPassInput = document.getElementById('roomPassInput');
const createCancel = document.getElementById('createCancel');
const createConfirm = document.getElementById('createConfirm');

// 加入房间弹窗
const joinOverlay = document.getElementById('joinOverlay');
const joinIdInput = document.getElementById('joinIdInput');
const joinIdErr = document.getElementById('joinIdErr');
const joinCancel = document.getElementById('joinCancel');
const joinConfirm = document.getElementById('joinConfirm');

// 密码弹窗
const passOverlay = document.getElementById('passOverlay');
const passInput = document.getElementById('passInput');
const passErr = document.getElementById('passErr');
const passCancel = document.getElementById('passCancel');
const passConfirm = document.getElementById('passConfirm');

let player = null;
let selectedRounds = 3;
let pendingJoinRoom = null; // 等待密码验证的房间
let inQueue = false;

// --- 提示 ---
function showToast(msg, type = '') {
  toast.textContent = msg;
  toast.className = 'toast show ' + type;
  setTimeout(() => { toast.className = 'toast'; }, 2500);
}

// --- 简单哈希（房间密码不明文存储） ---
function hashPass(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = ((h << 5) - h + str.charCodeAt(i)) | 0;
  }
  return 'h' + Math.abs(h).toString(36);
}

// ============ 初始化 ============
async function init() {
  player = await getCurrentPlayer();
  if (!player) {
    playerInfo.textContent = '未登录';
    showToast('请先登录或选择匿名游玩', 'error');
    return;
  }
  playerInfo.innerHTML = `当前身份：<strong style="color:var(--accent)">${escapeHtml(player.nickname)}</strong>${player.isAnonymous ? '（匿名）' : ''}<br>得分：${player.score}`;

  subscribeRooms();
}

// ============ 房间列表实时订阅 ============
function subscribeRooms() {
  // 初始加载
  loadRooms();

  // Realtime 订阅
  const channel = supabase.channel('rooms-list');
  channel.on('postgres_changes', {
    event: '*',
    schema: 'public',
    table: 'rooms',
  }, () => {
    loadRooms();
  });
  channel.subscribe();
}

async function loadRooms() {
  // 自动清理：将超过30分钟无活动的 waiting 房间标记为 finished
  const staleThreshold = new Date(Date.now() - 30 * 60 * 1000).toISOString();
  await supabase
    .from('rooms')
    .update({ status: 'finished' })
    .eq('status', 'waiting')
    .lt('updated_at', staleThreshold);

  const { data, error } = await supabase
    .from('rooms')
    .select('id, host_id, rounds, password, status, black_id, white_id, black_name, white_name, created_at')
    .eq('status', 'waiting')
    .order('created_at', { ascending: false });

  if (error) {
    roomList.innerHTML = '<div style="text-align:center;color:var(--danger);padding:20px;">加载失败</div>';
    return;
  }

  if (!data || data.length === 0) {
    roomList.innerHTML = '<div style="text-align:center;color:var(--text-dim);padding:40px;">暂无等待中的房间<br><span style="font-size:12px;">创建一个或等待其他玩家</span></div>';
    return;
  }

  roomList.innerHTML = data.map(r => {
    const isFull = r.black_id && r.white_id;
    const hasPass = !!r.password;
    const roundsText = r.rounds === 0 ? '无限' : `先赢${r.rounds}局`;
    return `
      <div class="room-item ${isFull ? 'full' : ''}" data-id="${r.id}" data-pass="${hasPass ? '1' : ''}">
        <span class="room-id">${r.id}</span>
        <span class="room-info">
          ${escapeHtml(r.black_name || '房主')} · ${roundsText}
        </span>
        ${hasPass ? '<span class="room-lock">🔒</span>' : ''}
        ${isFull ? '<span style="font-size:12px;color:var(--text-dim);">已满</span>' : ''}
      </div>
    `;
  }).join('');

  // 绑定点击
  roomList.querySelectorAll('.room-item:not(.full)').forEach(item => {
    item.addEventListener('click', () => {
      const roomId = item.dataset.id;
      const hasPass = item.dataset.pass === '1';
      attemptJoin(roomId, hasPass);
    });
  });
}

// ============ 创建房间 ============
createRoomBtn.addEventListener('click', () => {
  createOverlay.classList.add('active');
  roomIdInput.value = '';
  roomPassInput.value = '';
  roomIdErr.textContent = '';
});

createCancel.addEventListener('click', () => createOverlay.classList.remove('active'));
createOverlay.addEventListener('click', (e) => { if (e.target === createOverlay) createOverlay.classList.remove('active'); });

// 局数选择
roundsSelect.querySelectorAll('.select-option').forEach(opt => {
  opt.addEventListener('click', () => {
    roundsSelect.querySelectorAll('.select-option').forEach(o => o.classList.remove('active'));
    opt.classList.add('active');
    selectedRounds = parseInt(opt.dataset.val);
  });
});

createConfirm.addEventListener('click', async () => {
  const roomId = roomIdInput.value.trim();
  roomIdErr.textContent = '';

  if (!/^\d{4}$/.test(roomId)) {
    roomIdErr.textContent = '请输入4位数字房间号';
    return;
  }

  createConfirm.disabled = true;
  createConfirm.textContent = '创建中...';

  try {

  // 检查房间号唯一性（查询所有状态）
  const { data: existing } = await supabase
    .from('rooms')
    .select('id, status')
    .eq('id', roomId)
    .maybeSingle();

  if (existing) {
    if (existing.status === 'finished') {
      // 已结束的房间：删除后允许重建
      await supabase.from('rooms').delete().eq('id', roomId);
    } else {
      roomIdErr.textContent = '该房间号已存在';
      return;
    }
  }

  const password = roomPassInput.value.trim();
  const passHash = password ? hashPass(password) : null;

  const { error } = await supabase.from('rooms').insert({
    id: roomId,
    host_id: player.isAnonymous ? null : player.id,
    rounds: selectedRounds,
    password: passHash,
    status: 'waiting',
    black_id: player.isAnonymous ? null : player.id,
    black_name: player.nickname,
  });

  if (error) {
    roomIdErr.textContent = '创建失败：' + error.message;
    return;
  }

  createOverlay.classList.remove('active');
  showToast('房间创建成功', 'success');
  setTimeout(() => {
    location.href = `online-game.html?room=${roomId}`;
  }, 500);
  } catch (err) {
    roomIdErr.textContent = '创建失败，请重试';
  } finally {
    createConfirm.disabled = false;
    createConfirm.textContent = '创建';
  }
});

// ============ 加入房间 ============
joinRoomBtn.addEventListener('click', () => {
  joinOverlay.classList.add('active');
  joinIdInput.value = '';
  joinIdErr.textContent = '';
});

joinCancel.addEventListener('click', () => joinOverlay.classList.remove('active'));
joinOverlay.addEventListener('click', (e) => { if (e.target === joinOverlay) joinOverlay.classList.remove('active'); });

joinConfirm.addEventListener('click', async () => {
  const roomId = joinIdInput.value.trim();
  joinIdErr.textContent = '';

  if (!/^\d{4}$/.test(roomId)) {
    joinIdErr.textContent = '请输入4位数字房间号';
    return;
  }

  const { data: room } = await supabase
    .from('rooms')
    .select('*')
    .eq('id', roomId)
    .maybeSingle();

  if (!room) {
    joinIdErr.textContent = '该房间不存在';
    return;
  }

  if (room.status !== 'waiting') {
    joinIdErr.textContent = '该房间已在游戏中';
    return;
  }

  if (room.black_id && room.white_id) {
    joinIdErr.textContent = '房间已满';
    return;
  }

  joinOverlay.classList.remove('active');

  if (room.password) {
    // 需要密码
    pendingJoinRoom = room;
    passOverlay.classList.add('active');
    passInput.value = '';
    passErr.textContent = '';
  } else {
    doJoin(room);
  }
});

joinIdInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') joinConfirm.click(); });

// 密码验证
passCancel.addEventListener('click', () => { passOverlay.classList.remove('active'); pendingJoinRoom = null; });
passOverlay.addEventListener('click', (e) => { if (e.target === passOverlay) { passOverlay.classList.remove('active'); pendingJoinRoom = null; } });

passConfirm.addEventListener('click', () => {
  const input = passInput.value.trim();
  passErr.textContent = '';

  if (!input) { passErr.textContent = '请输入密码'; return; }

  if (hashPass(input) !== pendingJoinRoom.password) {
    passErr.textContent = '密码错误';
    return;
  }

  passOverlay.classList.remove('active');
  doJoin(pendingJoinRoom);
  pendingJoinRoom = null;
});

passInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') passConfirm.click(); });

// 点击列表房间加入
function attemptJoin(roomId, hasPass) {
  if (hasPass) {
    // 查询房间详情
    supabase.from('rooms').select('*').eq('id', roomId).single().then(({ data }) => {
      if (data) {
        pendingJoinRoom = data;
        passOverlay.classList.add('active');
        passInput.value = '';
        passErr.textContent = '';
      }
    });
  } else {
    supabase.from('rooms').select('*').eq('id', roomId).single().then(({ data }) => {
      if (data) doJoin(data);
    });
  }
}

// 执行加入
async function doJoin(room) {
  const { error } = await supabase
    .from('rooms')
    .update({
      white_id: player.isAnonymous ? null : player.id,
      white_name: player.nickname,
      status: 'playing',
    })
    .eq('id', room.id)
    .is('white_id', null);

  if (error) {
    showToast('加入失败：' + error.message, 'error');
    return;
  }

  showToast('加入成功', 'success');
  setTimeout(() => {
    location.href = `online-game.html?room=${room.id}`;
  }, 500);
}

// ============ 快速匹配 ============
matchBtn.addEventListener('click', async () => {
  if (inQueue) {
    await stopMatchmaking(player);
    inQueue = false;
    matchBtn.textContent = '快速匹配';
    matchHint.textContent = '已退出匹配队列';
    return;
  }

  inQueue = true;
  matchBtn.textContent = '取消匹配';
  matchHint.textContent = '正在寻找对手...';
  await startMatchmaking(player, (roomId) => {
    matchHint.textContent = '匹配成功！正在进入房间...';
    setTimeout(() => {
      location.href = `online-game.html?room=${roomId}`;
    }, 600);
  });
});

// ============ 工具 ============
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[c]);
}

// --- 启动 ---
init();
