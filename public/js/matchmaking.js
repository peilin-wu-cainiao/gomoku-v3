/**
 * 匹配系统：加入队列、客户端仲裁配对、创建房间、通知跳转
 */
import { supabase } from './supabase-client.js';

let matchChannel = null;
let notifyChannel = null;
let matchmakingActive = false;

/**
 * 生成随机4位房间号
 */
function genRoomId() {
  return String(Math.floor(1000 + Math.random() * 9000));
}

/**
 * 开始匹配
 * @param {object} player - {id, nickname, isAnonymous}
 * @param {function} onMatched - 匹配成功回调，参数为 roomId
 */
export async function startMatchmaking(player, onMatched) {
  matchmakingActive = false;

  // 加入队列
  await supabase.from('matchmaking_queue').insert({
    player_id: player.id,
    player_name: player.nickname,
  });

  // 监听匹配通知广播（由仲裁方发出）
  notifyChannel = supabase.channel('match-notify');
  notifyChannel.on('broadcast', { event: 'matched' }, ({ payload }) => {
    if (payload.players && payload.players.includes(player.id)) {
      matchmakingActive = true;
      onMatched(payload.roomId);
      cleanup();
    }
  });
  notifyChannel.subscribe();

  // 监听队列变化
  matchChannel = supabase.channel('matchmaking');
  matchChannel.on('postgres_changes', {
    event: '*',
    schema: 'public',
    table: 'matchmaking_queue',
  }, async () => {
    if (matchmakingActive) return;
    await tryMatch(player, onMatched);
  });
  matchChannel.subscribe();

  // 立即尝试一次（可能队列里已有人）
  await tryMatch(player, onMatched);
}

/**
 * 尝试匹配（客户端仲裁）
 */
async function tryMatch(player, onMatched) {
  const { data: queue } = await supabase
    .from('matchmaking_queue')
    .select('player_id, player_name, joined_at')
    .order('joined_at', { ascending: true });

  if (!queue || queue.length < 2) return;

  // 取最早的两个
  const first = queue[0];
  const second = queue[1];

  // 只有 player_id 字典序较小的一方负责执行匹配（避免竞争）
  const arbiter = first.player_id < second.player_id ? first.player_id : second.player_id;
  if (player.id !== arbiter) return;

  // 确认自己是配对中的一方
  if (player.id !== first.player_id && player.id !== second.player_id) return;

  matchmakingActive = true;

  // 生成房间
  let roomId = genRoomId();

  // 确保房间号不冲突
  const { data: existing } = await supabase
    .from('rooms')
    .select('id')
    .eq('id', roomId)
    .in('status', ['waiting', 'playing'])
    .maybeSingle();
  if (existing) roomId = genRoomId();

  // 创建房间
  const { error } = await supabase.from('rooms').insert({
    id: roomId,
    rounds: 3,
    password: null,
    status: 'playing',
    black_id: first.player_id.startsWith('anon_') ? null : first.player_id,
    white_id: second.player_id.startsWith('anon_') ? null : second.player_id,
    black_name: first.player_name,
    white_name: second.player_name,
  });

  if (error) {
    console.error('[matchmaking] 创建房间失败:', error);
    matchmakingActive = false;
    return;
  }

  // 从队列中移除双方
  await supabase.from('matchmaking_queue').delete().eq('player_id', first.player_id);
  await supabase.from('matchmaking_queue').delete().eq('player_id', second.player_id);

  // 通过 broadcast 通知双方（包括自己）
  const broadcastChannel = supabase.channel('match-notify');
  broadcastChannel.subscribe(async (status) => {
    if (status === 'SUBSCRIBED') {
      await broadcastChannel.send({
        type: 'broadcast',
        event: 'matched',
        payload: { roomId, players: [first.player_id, second.player_id] },
      });
    }
  });

  // 自己直接回调（不依赖广播）
  onMatched(roomId);
  cleanup();
}

/**
 * 停止匹配
 */
export async function stopMatchmaking(player) {
  await supabase.from('matchmaking_queue').delete().eq('player_id', player.id);
  cleanup();
}

function cleanup() {
  if (matchChannel) {
    supabase.removeChannel(matchChannel);
    matchChannel = null;
  }
  if (notifyChannel) {
    supabase.removeChannel(notifyChannel);
    notifyChannel = null;
  }
  matchmakingActive = false;
}
