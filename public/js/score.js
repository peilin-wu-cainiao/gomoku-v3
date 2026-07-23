/**
 * 积分系统 + 匿名会话管理
 */
import { supabase, getCurrentProfile } from './supabase-client.js';

// --- 动物昵称库 ---
export const ANIMAL_NAMES = [
  '机智的狐狸', '快乐的小猫', '勇敢的狮子', '温柔的兔子', '调皮的猴子',
  '沉稳的大象', '灵巧的松鼠', '优雅的仙鹤', '憨厚的熊猫', '敏捷的猎豹',
  '聪明的海豚', '忠诚的小狗', '自由的飞鸟', '神秘的猫头鹰', '威武的老虎',
  '可爱的仓鼠', '悠闲的考拉', '勤劳的蜜蜂', '美丽的孔雀', '坚强的乌龟',
  '活泼的鹦鹉', '安静的树懒', '热情的企鹅', '冷酷的鲨鱼', '温柔的绵羊',
  '机灵的水獭', '高傲的天鹅', '踏实的黄牛', '飘逸的蝴蝶', '凶猛的鳄鱼',
  '温顺的鹿', '狡猾的蛇', '勤劳的蚂蚁', '快乐的刺猬', '淡定的青蛙',
  '优雅的猫咪', '憨态的河马', '迅猛的雄鹰', '低调的变色龙', '闪耀的萤火虫',
  '温柔的羊驼', '可爱的浣熊', '机警的猫鼬', '慢悠悠的蜗牛', '胖嘟嘟的海豹',
  '灵巧的燕子', '威严的灰狼', '呆萌的水豚', '高冷的波斯猫', '元气的小鹿',
];

const ANON_KEY = 'gomoku3_anon_session';

/**
 * 创建匿名会话
 */
export function createAnonymousSession() {
  const nickname = ANIMAL_NAMES[Math.floor(Math.random() * ANIMAL_NAMES.length)];
  const session = {
    id: 'anon_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36),
    nickname,
    score: 0,
    isAnonymous: true,
    createdAt: Date.now(),
  };
  localStorage.setItem(ANON_KEY, JSON.stringify(session));
  return session;
}

/**
 * 获取当前匿名会话
 */
export function getAnonymousSession() {
  try {
    const raw = localStorage.getItem(ANON_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/**
 * 清除匿名会话
 */
export function clearAnonymousSession() {
  localStorage.removeItem(ANON_KEY);
}

/**
 * 获取当前玩家信息（优先已登录用户，其次匿名）
 * @returns {Promise<{id, nickname, score, isAnonymous}>}
 */
export async function getCurrentPlayer() {
  const profile = await getCurrentProfile();
  if (profile) {
    return {
      id: profile.id,
      nickname: profile.nickname,
      score: profile.score,
      isAnonymous: false,
    };
  }
  const anon = getAnonymousSession();
  if (anon) {
    return {
      id: anon.id,
      nickname: anon.nickname,
      score: anon.score,
      isAnonymous: true,
    };
  }
  return null;
}

/**
 * 比赛结束后加分
 * @param {boolean} isWinner - 当前玩家是否是胜方
 */
export async function addScore(isWinner) {
  if (!isWinner) return;

  const profile = await getCurrentProfile();
  if (profile) {
    // 注册用户：写入数据库
    await supabase
      .from('profiles')
      .update({ score: profile.score + 1 })
      .eq('id', profile.id);
    return;
  }

  // 匿名用户：仅更新 localStorage
  const anon = getAnonymousSession();
  if (anon) {
    anon.score += 1;
    localStorage.setItem(ANON_KEY, JSON.stringify(anon));
  }
}

/**
 * 页面关闭时清理匿名会话（由调用方在 beforeunload 中调用）
 */
export function cleanupAnonymous() {
  const anon = getAnonymousSession();
  if (anon) {
    clearAnonymousSession();
  }
}
