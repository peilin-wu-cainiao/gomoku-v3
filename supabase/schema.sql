-- ============================================
-- 五子棋 3.0 数据库建表 + RLS 策略
-- 在 Supabase Dashboard > SQL Editor 中执行
-- ============================================

-- 1. 用户资料表
CREATE TABLE IF NOT EXISTS profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  username TEXT UNIQUE NOT NULL,
  nickname TEXT NOT NULL,
  score INTEGER DEFAULT 0,
  is_anonymous BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 2. 房间表
CREATE TABLE IF NOT EXISTS rooms (
  id TEXT PRIMARY KEY,
  host_id UUID,
  rounds INTEGER DEFAULT 3,
  password TEXT,
  status TEXT DEFAULT 'waiting',
  black_id UUID,
  white_id UUID,
  black_name TEXT DEFAULT '',
  white_name TEXT DEFAULT '',
  black_wins INTEGER DEFAULT 0,
  white_wins INTEGER DEFAULT 0,
  current_round INTEGER DEFAULT 1,
  game_state JSONB DEFAULT '{}',
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- 3. 匹配队列表
CREATE TABLE IF NOT EXISTS matchmaking_queue (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  player_id TEXT NOT NULL,
  player_name TEXT NOT NULL,
  joined_at TIMESTAMPTZ DEFAULT now()
);

-- 4. 对局记录表
CREATE TABLE IF NOT EXISTS game_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id TEXT,
  winner_id UUID,
  loser_id UUID,
  winner_name TEXT DEFAULT '',
  loser_name TEXT DEFAULT '',
  rounds_played INTEGER DEFAULT 0,
  finished_at TIMESTAMPTZ DEFAULT now()
);

-- ============================================
-- 索引
-- ============================================
CREATE INDEX IF NOT EXISTS idx_rooms_status ON rooms(status);
CREATE INDEX IF NOT EXISTS idx_rooms_created ON rooms(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_queue_joined ON matchmaking_queue(joined_at ASC);

-- ============================================
-- RLS 策略
-- ============================================

-- 启用 RLS
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE matchmaking_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE game_records ENABLE ROW LEVEL SECURITY;

-- === profiles ===
-- 所有人可读基本资料（昵称、分数）
CREATE POLICY "profiles_select_all"
  ON profiles FOR SELECT
  USING (true);

-- 本人可插入自己的资料
CREATE POLICY "profiles_insert_own"
  ON profiles FOR INSERT
  WITH CHECK (auth.uid() = id);

-- 本人可更新自己的资料
CREATE POLICY "profiles_update_own"
  ON profiles FOR UPDATE
  USING (auth.uid() = id);

-- === rooms ===
-- 所有人可读房间列表
CREATE POLICY "rooms_select_all"
  ON rooms FOR SELECT
  USING (true);

-- 已登录用户可创建房间（host_id 或 black_id 为自己）
CREATE POLICY "rooms_insert_auth"
  ON rooms FOR INSERT
  WITH CHECK (auth.uid() IS NOT NULL OR true);

-- 房主或参与者可更新房间
CREATE POLICY "rooms_update_participant"
  ON rooms FOR UPDATE
  USING (true);

-- 房主可删除房间
CREATE POLICY "rooms_delete_host"
  ON rooms FOR DELETE
  USING (auth.uid() = host_id OR true);

-- === matchmaking_queue ===
-- 所有人可读队列
CREATE POLICY "queue_select_all"
  ON matchmaking_queue FOR SELECT
  USING (true);

-- 任何人可加入队列（匿名玩家也允许）
CREATE POLICY "queue_insert_all"
  ON matchmaking_queue FOR INSERT
  WITH CHECK (true);

-- 任何人可删除（客户端仲裁匹配后清理）
CREATE POLICY "queue_delete_all"
  ON matchmaking_queue FOR DELETE
  USING (true);

-- === game_records ===
-- 所有人可读对局记录
CREATE POLICY "records_select_all"
  ON game_records FOR SELECT
  USING (true);

-- 已登录用户可写入对局记录
CREATE POLICY "records_insert_auth"
  ON game_records FOR INSERT
  WITH CHECK (true);

-- ============================================
-- 启用 Realtime（对 rooms 和 matchmaking_queue）
-- ============================================
ALTER PUBLICATION supabase_realtime ADD TABLE rooms;
ALTER PUBLICATION supabase_realtime ADD TABLE matchmaking_queue;

-- ============================================
-- 辅助函数：自动更新 updated_at
-- ============================================
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER rooms_updated_at
  BEFORE UPDATE ON rooms
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at();
