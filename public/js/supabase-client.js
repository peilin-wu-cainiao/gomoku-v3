/**
 * Supabase 客户端初始化
 * 依赖页面中通过 <script> 标签加载的 Supabase JS SDK（全局 window.supabase）
 */
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './supabase-config.js';

const { createClient } = window.supabase;

export const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
  },
  realtime: {
    params: { eventsPerSecond: 10 },
  },
});

// 兼容其他模块的 import { supabase } 写法
export { sb as supabase };

/**
 * 获取当前登录用户（Supabase Auth）
 * @returns {Promise<object|null>} user 对象或 null
 */
export async function getCurrentUser() {
  const { data: { user } } = await sb.auth.getUser();
  return user;
}

/**
 * 获取当前用户的 profile 记录
 * @returns {Promise<object|null>}
 */
export async function getCurrentProfile() {
  const user = await getCurrentUser();
  if (!user) return null;
  const { data } = await sb
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .single();
  return data;
}

/**
 * 检查是否已配置 Supabase
 */
export function isConfigured() {
  return SUPABASE_URL !== 'https://your-project.supabase.co'
    && SUPABASE_ANON_KEY !== 'your-anon-key-here';
}
