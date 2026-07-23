/**
 * 大厅逻辑：导航、登录状态、匿名游玩确认
 */
import { supabase, getCurrentProfile, isConfigured } from './supabase-client.js';
import { showAccountModal } from './auth.js';
import { createAnonymousSession, getAnonymousSession, ANIMAL_NAMES } from './score.js';

// --- DOM ---
const userBar = document.getElementById('userBar');
const statusDot = document.getElementById('statusDot');
const userDisplay = document.getElementById('userDisplay');
const menuAccount = document.getElementById('menuAccount');
const menuOnline = document.getElementById('menuOnline');
const accountOverlay = document.getElementById('accountOverlay');
const anonOverlay = document.getElementById('anonOverlay');
const anonCancel = document.getElementById('anonCancel');
const anonConfirm = document.getElementById('anonConfirm');
const toast = document.getElementById('toast');

// --- 提示条 ---
export function showToast(msg, type = '') {
  toast.textContent = msg;
  toast.className = 'toast show ' + type;
  setTimeout(() => { toast.className = 'toast'; }, 2500);
}

// --- 更新用户状态栏 ---
export async function refreshUserBar() {
  const profile = await getCurrentProfile();
  const anon = getAnonymousSession();

  if (profile) {
    statusDot.classList.remove('offline');
    userDisplay.textContent = profile.nickname;
  } else if (anon) {
    statusDot.classList.remove('offline');
    userDisplay.textContent = anon.nickname + '（匿名）';
  } else {
    statusDot.classList.add('offline');
    userDisplay.textContent = '未登录';
  }
}

// --- 我的账号 ---
menuAccount.addEventListener('click', () => {
  showAccountModal(accountOverlay);
});

// 点击遮罩关闭
accountOverlay.addEventListener('click', (e) => {
  if (e.target === accountOverlay) {
    accountOverlay.classList.remove('active');
  }
});

// --- 在线游戏 ---
menuOnline.addEventListener('click', async () => {
  if (!isConfigured()) {
    showToast('请先配置 Supabase（编辑 js/supabase-config.js）', 'error');
    return;
  }

  const profile = await getCurrentProfile();
  const anon = getAnonymousSession();

  if (profile || anon) {
    // 已登录或已有匿名会话，直接进入房间列表
    location.href = 'rooms.html';
  } else {
    // 未登录，弹出匿名确认
    anonOverlay.classList.add('active');
  }
});

// 匿名游玩
anonConfirm.addEventListener('click', () => {
  createAnonymousSession();
  anonOverlay.classList.remove('active');
  showToast('已创建匿名身份', 'success');
  refreshUserBar();
  setTimeout(() => { location.href = 'rooms.html'; }, 600);
});

anonCancel.addEventListener('click', () => {
  anonOverlay.classList.remove('active');
  showAccountModal(accountOverlay);
});

anonOverlay.addEventListener('click', (e) => {
  if (e.target === anonOverlay) anonOverlay.classList.remove('active');
});

// --- 监听 auth 状态变化 ---
supabase.auth.onAuthStateChange(() => {
  refreshUserBar();
});

// 监听自定义 auth-changed 事件（来自 auth.js）
document.addEventListener('auth-changed', () => {
  refreshUserBar();
});

// 暴露给 auth.js 使用
window.refreshUserBar = refreshUserBar;

// --- 初始化 ---
refreshUserBar();
