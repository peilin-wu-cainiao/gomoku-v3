/**
 * 账号系统：注册 / 登录 / 我的账号 / 修改密码 / 登出
 */
import { supabase, getCurrentUser, getCurrentProfile } from './supabase-client.js';

const EMAIL_SUFFIX = '@gomoku.app';

// --- 校验正则 ---
const RE_NICKNAME = /^[\u4e00-\u9fa5a-zA-Z]{1,12}$/;
const RE_USERNAME = /^[a-zA-Z_]{3,20}$/;

/**
 * 显示账号弹窗（根据登录状态决定显示登录/注册还是我的账号）
 */
export async function showAccountModal(overlay) {
  const modal = overlay.querySelector('.modal') || overlay.querySelector('#accountModal');
  // 立即显示弹窗，避免网络延迟导致无响应
  modal.innerHTML = '<div style="text-align:center;padding:30px;color:var(--text-dim);">加载中...</div>';
  overlay.classList.add('active');

  try {
    const user = await getCurrentUser();
    if (user) {
      renderProfile(modal, overlay);
    } else {
      renderAuthTabs(modal, overlay);
    }
  } catch (err) {
    modal.innerHTML = '<div style="text-align:center;padding:30px;color:var(--danger);">加载失败，请关闭重试</div>';
  }
}

// ============ 登录/注册面板 ============
function renderAuthTabs(modal, overlay) {
  modal.innerHTML = `
    <div class="tabs">
      <button class="tab active" data-tab="login">登录</button>
      <button class="tab" data-tab="register">注册</button>
    </div>
    <div id="authBody" style="margin-top:20px;"></div>
  `;

  const tabs = modal.querySelectorAll('.tab');
  const body = modal.querySelector('#authBody');

  function switchTab(name) {
    tabs.forEach(t => t.classList.toggle('active', t.dataset.tab === name));
    if (name === 'login') renderLogin(body, overlay);
    else renderRegister(body, overlay);
  }

  tabs.forEach(t => t.addEventListener('click', () => switchTab(t.dataset.tab)));
  switchTab('login');
}

// --- 登录表单 ---
function renderLogin(container, overlay) {
  container.innerHTML = `
    <div class="input-group">
      <label>账号名称</label>
      <input class="input" id="loginUser" placeholder="英文字母和下划线" autocomplete="username" />
      <div class="input-error" id="loginUserErr"></div>
    </div>
    <div class="input-group" style="margin-top:12px;">
      <label>密码</label>
      <input class="input" id="loginPass" type="password" placeholder="输入密码" autocomplete="current-password" />
      <div class="input-error" id="loginPassErr"></div>
    </div>
    <button class="btn btn-primary btn-block" id="loginBtn" style="margin-top:20px;">登录</button>
  `;

  const btn = container.querySelector('#loginBtn');
  btn.addEventListener('click', () => handleLogin(container, overlay));
  container.querySelector('#loginPass').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') btn.click();
  });
}

async function handleLogin(container, overlay) {
  const username = container.querySelector('#loginUser').value.trim();
  const password = container.querySelector('#loginPass').value;
  const userErr = container.querySelector('#loginUserErr');
  const passErr = container.querySelector('#loginPassErr');

  userErr.textContent = '';
  passErr.textContent = '';

  if (!username) { userErr.textContent = '请输入账号名称'; return; }
  if (!password) { passErr.textContent = '请输入密码'; return; }

  // 先检查账号是否存在
  const { data: profile } = await supabase
    .from('profiles')
    .select('id')
    .eq('username', username)
    .maybeSingle();

  if (!profile) {
    userErr.textContent = '账号不存在';
    return;
  }

  // 尝试登录
  const { error } = await supabase.auth.signInWithPassword({
    email: username + EMAIL_SUFFIX,
    password,
  });

  if (error) {
    passErr.textContent = '密码错误';
    return;
  }

  overlay.classList.remove('active');
  if (window.refreshUserBar) window.refreshUserBar();
  // 触发 lobby 的刷新
  document.dispatchEvent(new CustomEvent('auth-changed'));
}

// --- 注册表单 ---
function renderRegister(container, overlay) {
  container.innerHTML = `
    <div class="input-group">
      <label>昵称（中文或英文）</label>
      <input class="input" id="regNick" placeholder="如：小明 或 Alice" maxlength="12" />
      <div class="input-error" id="regNickErr"></div>
    </div>
    <div class="input-group" style="margin-top:12px;">
      <label>账号名称（英文和下划线）</label>
      <input class="input" id="regUser" placeholder="如：player_one" maxlength="20" />
      <div class="input-error" id="regUserErr"></div>
    </div>
    <div class="input-group" style="margin-top:12px;">
      <label>密码</label>
      <input class="input" id="regPass" type="password" placeholder="数字、字母或特殊符号" />
      <div class="input-error" id="regPassErr"></div>
    </div>
    <div class="input-group" style="margin-top:12px;">
      <label>确认密码</label>
      <input class="input" id="regPass2" type="password" placeholder="再次输入密码" />
      <div class="input-error" id="regPass2Err"></div>
    </div>
    <button class="btn btn-primary btn-block" id="regBtn" style="margin-top:20px;">注册</button>
  `;

  const btn = container.querySelector('#regBtn');
  btn.addEventListener('click', () => handleRegister(container, overlay));
  container.querySelector('#regPass2').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') btn.click();
  });
}

async function handleRegister(container, overlay) {
  const nickname = container.querySelector('#regNick').value.trim();
  const username = container.querySelector('#regUser').value.trim();
  const password = container.querySelector('#regPass').value;
  const password2 = container.querySelector('#regPass2').value;

  const nickErr = container.querySelector('#regNickErr');
  const userErr = container.querySelector('#regUserErr');
  const passErr = container.querySelector('#regPassErr');
  const pass2Err = container.querySelector('#regPass2Err');

  // 清空错误
  [nickErr, userErr, passErr, pass2Err].forEach(el => el.textContent = '');

  // 校验
  if (!RE_NICKNAME.test(nickname)) {
    nickErr.textContent = '仅限中文和英文字母，1-12个字符';
    return;
  }
  if (!RE_USERNAME.test(username)) {
    userErr.textContent = '仅限英文字母和下划线，3-20个字符';
    return;
  }
  if (password.length < 6) {
    passErr.textContent = '密码至少6个字符';
    return;
  }
  if (password !== password2) {
    pass2Err.textContent = '两次输入的密码不一致';
    return;
  }

  // 检查用户名唯一性
  const { data: existing } = await supabase
    .from('profiles')
    .select('id')
    .eq('username', username)
    .maybeSingle();

  if (existing) {
    userErr.textContent = '该账号名称已被使用';
    return;
  }

  // 创建 Supabase Auth 用户
  const { data: authData, error: authErr } = await supabase.auth.signUp({
    email: username + EMAIL_SUFFIX,
    password,
  });

  if (authErr) {
    passErr.textContent = authErr.message || '注册失败';
    return;
  }

  const userId = authData.user?.id;
  if (!userId) {
    passErr.textContent = '注册异常，请重试';
    return;
  }

  // 等待会话生效（确保 RLS 能识别 auth.uid()）
  await supabase.auth.getSession();

  // 插入 profiles 表
  const { error: profileErr } = await supabase.from('profiles').insert({
    id: userId,
    username,
    nickname,
    score: 0,
    is_anonymous: false,
  });

  if (profileErr) {
    // 插入失败时回滚：删除刚创建的 auth 用户
    await supabase.auth.admin?.deleteUser(userId).catch(() => {});
    // 尝试通过重新登录来删除（备用方案）
    await supabase.auth.signOut();
    passErr.textContent = '创建资料失败，请重试';
    return;
  }

  overlay.classList.remove('active');
  // 延迟触发刷新（等待数据库一致性）
  setTimeout(() => {
    document.dispatchEvent(new CustomEvent('auth-changed'));
  }, 300);
}

// ============ 我的账号面板 ============
async function renderProfile(modal, overlay) {
  const profile = await getCurrentProfile();
  if (!profile) {
    modal.innerHTML = '<p style="text-align:center;color:var(--text-muted);">加载失败</p>';
    return;
  }

  modal.innerHTML = `
    <div class="modal-title">我的账号</div>
    <div style="display:flex;flex-direction:column;gap:14px;">
      <div class="player-row">
        <span class="name">账号</span>
        <span class="score-badge">${escapeHtml(profile.username)}</span>
      </div>
      <div class="player-row">
        <span class="name">昵称</span>
        <span class="score-badge">${escapeHtml(profile.nickname)}</span>
      </div>
      <div class="player-row">
        <span class="name">得分</span>
        <span class="score-badge" style="font-size:18px;">${profile.score}</span>
      </div>
    </div>
    <div style="display:flex;flex-direction:column;gap:10px;margin-top:24px;">
      <button class="btn btn-secondary btn-block" id="changePassBtn">修改密码</button>
      <button class="btn btn-danger btn-block" id="logoutBtn">退出登录</button>
    </div>
    <div id="changePassArea"></div>
  `;

  modal.querySelector('#logoutBtn').addEventListener('click', async () => {
    await supabase.auth.signOut();
    overlay.classList.remove('active');
    document.dispatchEvent(new CustomEvent('auth-changed'));
  });

  modal.querySelector('#changePassBtn').addEventListener('click', () => {
    renderChangePassword(modal.querySelector('#changePassArea'), overlay);
  });
}

// --- 修改密码 ---
function renderChangePassword(container, overlay) {
  container.innerHTML = `
    <div style="margin-top:20px;padding-top:16px;border-top:1px solid var(--border-light);">
      <div class="input-group">
        <label>当前密码</label>
        <input class="input" id="cpOld" type="password" />
        <div class="input-error" id="cpOldErr"></div>
      </div>
      <div class="input-group" style="margin-top:12px;">
        <label>新密码</label>
        <input class="input" id="cpNew" type="password" />
        <div class="input-error" id="cpNewErr"></div>
      </div>
      <div class="input-group" style="margin-top:12px;">
        <label>确认新密码</label>
        <input class="input" id="cpNew2" type="password" />
        <div class="input-error" id="cpNew2Err"></div>
      </div>
      <button class="btn btn-primary btn-block" id="cpSubmit" style="margin-top:16px;">确认修改</button>
    </div>
  `;

  container.querySelector('#cpSubmit').addEventListener('click', () => handleChangePassword(container, overlay));
}

async function handleChangePassword(container, overlay) {
  const oldPass = container.querySelector('#cpOld').value;
  const newPass = container.querySelector('#cpNew').value;
  const newPass2 = container.querySelector('#cpNew2').value;
  const oldErr = container.querySelector('#cpOldErr');
  const newErr = container.querySelector('#cpNewErr');
  const new2Err = container.querySelector('#cpNew2Err');

  [oldErr, newErr, new2Err].forEach(el => el.textContent = '');

  if (!oldPass) { oldErr.textContent = '请输入当前密码'; return; }
  if (newPass.length < 6) { newErr.textContent = '新密码至少6个字符'; return; }
  if (newPass !== newPass2) { new2Err.textContent = '两次输入不一致'; return; }

  // 验证当前密码：尝试重新登录
  const user = await getCurrentUser();
  const profile = await getCurrentProfile();
  if (!user || !profile) return;

  const { error: verifyErr } = await supabase.auth.signInWithPassword({
    email: profile.username + EMAIL_SUFFIX,
    password: oldPass,
  });

  if (verifyErr) {
    oldErr.textContent = '当前密码不正确';
    return;
  }

  // 更新密码
  const { error: updateErr } = await supabase.auth.updateUser({ password: newPass });
  if (updateErr) {
    newErr.textContent = updateErr.message || '修改失败';
    return;
  }

  container.innerHTML = '<p style="text-align:center;color:var(--success);margin-top:16px;">密码修改成功</p>';
  setTimeout(() => { overlay.classList.remove('active'); }, 1200);
}

// --- 工具 ---
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[c]);
}
