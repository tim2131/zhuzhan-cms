-- 築站 CMS 資料表：所有內容都有 sandbox_id（訪客沙盒）與 site_id（站台）
CREATE TABLE IF NOT EXISTS sandboxes (
  id CHAR(22) NOT NULL PRIMARY KEY,
  ip_hash CHAR(16) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  permanent TINYINT(1) NOT NULL DEFAULT 0,
  KEY idx_last_seen (last_seen_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS counters (
  k VARCHAR(32) NOT NULL PRIMARY KEY,
  n BIGINT NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 站台：每個沙盒一個主站台＋數個子站台
CREATE TABLE IF NOT EXISTS sites (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  sandbox_id CHAR(22) NOT NULL,
  code VARCHAR(40) NOT NULL,
  name VARCHAR(80) NOT NULL,
  description VARCHAR(300) NOT NULL DEFAULT '',
  is_main TINYINT(1) NOT NULL DEFAULT 0,
  status ENUM('active','disabled') NOT NULL DEFAULT 'active',
  lang VARCHAR(10) NOT NULL DEFAULT 'zh-TW',
  domain_mode ENUM('path','subdomain','custom') NOT NULL DEFAULT 'path',
  domain VARCHAR(120) NOT NULL DEFAULT '',
  owner_email VARCHAR(120) NOT NULL DEFAULT '',
  settings JSON NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_code (sandbox_id, code),
  CONSTRAINT fk_sites_sbx FOREIGN KEY (sandbox_id) REFERENCES sandboxes(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS users (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  sandbox_id CHAR(22) NOT NULL,
  site_id INT UNSIGNED NOT NULL,
  account VARCHAR(60) NOT NULL,
  email VARCHAR(120) NOT NULL,
  name VARCHAR(40) NOT NULL,
  role ENUM('rescue','super','admin','user') NOT NULL DEFAULT 'user',
  password_hash VARCHAR(80) NOT NULL,
  password_history JSON NULL,
  password_changed_at DATETIME NULL,
  status ENUM('active','disabled') NOT NULL DEFAULT 'active',
  failed_count INT NOT NULL DEFAULT 0,
  locked_until DATETIME NULL,
  must_change_password TINYINT(1) NOT NULL DEFAULT 0,
  twofa TINYINT(1) NOT NULL DEFAULT 1,
  expires_at DATE NULL,
  token_version INT NOT NULL DEFAULT 1,
  last_login_at DATETIME NULL,
  last_active_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_account (site_id, account),
  KEY idx_sbx (sandbox_id),
  CONSTRAINT fk_users_site FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 兩步驟驗證碼（示範版直接在畫面顯示）
CREATE TABLE IF NOT EXISTS otp_codes (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL,
  code_hash CHAR(64) NOT NULL,
  expires_at DATETIME NOT NULL,
  tries INT NOT NULL DEFAULT 0,
  CONSTRAINT fk_otp_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS media (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  sandbox_id CHAR(22) NOT NULL,
  site_id INT UNSIGNED NOT NULL,
  name VARCHAR(160) NOT NULL,
  mime VARCHAR(60) NOT NULL,
  size INT UNSIGNED NOT NULL DEFAULT 0,
  width INT UNSIGNED NULL,
  height INT UNSIGNED NULL,
  alt VARCHAR(200) NOT NULL DEFAULT '',
  caption VARCHAR(300) NOT NULL DEFAULT '',
  category_id INT UNSIGNED NULL,
  uploader_id INT UNSIGNED NULL,
  src VARCHAR(200) NULL,
  data LONGBLOB NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_site (site_id),
  CONSTRAINT fk_media_site FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 分類與標籤（文章分類、文章標籤、媒體分類）
CREATE TABLE IF NOT EXISTS terms (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  sandbox_id CHAR(22) NOT NULL,
  site_id INT UNSIGNED NOT NULL,
  taxonomy ENUM('post_category','post_tag','media_category') NOT NULL,
  name VARCHAR(60) NOT NULL,
  slug VARCHAR(80) NOT NULL,
  description VARCHAR(200) NOT NULL DEFAULT '',
  locked TINYINT(1) NOT NULL DEFAULT 0,
  UNIQUE KEY uq_slug (site_id, taxonomy, slug),
  CONSTRAINT fk_terms_site FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 頁面與文章共用一張表（kind 區分），外部連結也是一種文章
CREATE TABLE IF NOT EXISTS contents (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  sandbox_id CHAR(22) NOT NULL,
  site_id INT UNSIGNED NOT NULL,
  kind ENUM('page','post','link') NOT NULL,
  title VARCHAR(200) NOT NULL,
  slug VARCHAR(200) NOT NULL DEFAULT '',
  visibility ENUM('publish','draft','private','password') NOT NULL DEFAULT 'draft',
  password VARCHAR(80) NULL,
  author_id INT UNSIGNED NULL,
  body JSON NULL,
  excerpt VARCHAR(500) NOT NULL DEFAULT '',
  url VARCHAR(500) NULL,
  category_id INT UNSIGNED NULL,
  featured_media_id INT UNSIGNED NULL,
  seo JSON NULL,
  options JSON NULL,
  show_from DATE NULL,
  show_to DATE NULL,
  review_status ENUM('none','pending') NOT NULL DEFAULT 'none',
  review_target ENUM('publish','private','password') NULL,
  reject_reason VARCHAR(300) NULL,
  review_by INT UNSIGNED NULL,
  review_at DATETIME NULL,
  -- 已上線的內容被沒有發布權限的人修改時，修改稿先放這裡，審核通過才換上
  pending_body JSON NULL,
  views INT UNSIGNED NOT NULL DEFAULT 0,
  published_at DATETIME NULL,
  deleted_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_site_kind (site_id, kind, deleted_at),
  KEY idx_slug (site_id, kind, slug),
  CONSTRAINT fk_contents_site FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS content_tags (
  content_id INT UNSIGNED NOT NULL,
  term_id INT UNSIGNED NOT NULL,
  PRIMARY KEY (content_id, term_id),
  CONSTRAINT fk_ct_content FOREIGN KEY (content_id) REFERENCES contents(id) ON DELETE CASCADE,
  CONSTRAINT fk_ct_term FOREIGN KEY (term_id) REFERENCES terms(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 修訂版本：頁面、文章、模板、頁首頁尾都保留（entity 區分，刪除主體時一併清掉）
CREATE TABLE IF NOT EXISTS revisions (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  sandbox_id CHAR(22) NOT NULL,
  entity ENUM('content','template') NOT NULL,
  entity_id INT UNSIGNED NOT NULL,
  title VARCHAR(200) NOT NULL,
  body JSON NULL,
  author_id INT UNSIGNED NULL,
  author_name VARCHAR(40) NOT NULL DEFAULT '',
  note VARCHAR(120) NOT NULL DEFAULT '',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_entity (entity, entity_id),
  CONSTRAINT fk_rev_sbx FOREIGN KEY (sandbox_id) REFERENCES sandboxes(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 模板（頁面、文章）與版面配置（頁首、頁尾）
CREATE TABLE IF NOT EXISTS templates (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  sandbox_id CHAR(22) NOT NULL,
  site_id INT UNSIGNED NOT NULL,
  type ENUM('page','post','header','footer') NOT NULL,
  name VARCHAR(120) NOT NULL,
  description VARCHAR(300) NOT NULL DEFAULT '',
  status ENUM('active','disabled') NOT NULL DEFAULT 'disabled',
  author_id INT UNSIGNED NULL,
  body JSON NULL,
  options JSON NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_site_type (site_id, type),
  CONSTRAINT fk_tpl_site FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 區塊版型（站台）、我的元件（個人）、樣式片段
CREATE TABLE IF NOT EXISTS blocks (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  sandbox_id CHAR(22) NOT NULL,
  site_id INT UNSIGNED NOT NULL,
  scope ENUM('site','mine','style') NOT NULL,
  owner_id INT UNSIGNED NULL,
  name VARCHAR(80) NOT NULL,
  category VARCHAR(40) NOT NULL DEFAULT '',
  body JSON NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_site_scope (site_id, scope),
  CONSTRAINT fk_blocks_site FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS navbars (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  sandbox_id CHAR(22) NOT NULL,
  site_id INT UNSIGNED NOT NULL,
  title VARCHAR(80) NOT NULL,
  status ENUM('active','disabled') NOT NULL DEFAULT 'active',
  brand_mode ENUM('none','text','image') NOT NULL DEFAULT 'text',
  brand_text VARCHAR(60) NOT NULL DEFAULT '',
  brand_media_id INT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_nav_site FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS nav_items (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  navbar_id INT UNSIGNED NOT NULL,
  parent_id INT UNSIGNED NULL,
  sort INT NOT NULL DEFAULT 0,
  title VARCHAR(80) NOT NULL,
  type ENUM('page','post','category','url','heading') NOT NULL DEFAULT 'url',
  ref_id INT UNSIGNED NULL,
  url VARCHAR(500) NULL,
  KEY idx_nav (navbar_id),
  CONSTRAINT fk_navitem_nav FOREIGN KEY (navbar_id) REFERENCES navbars(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 橫幅、跑馬燈（group＋items）
CREATE TABLE IF NOT EXISTS feeds (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  sandbox_id CHAR(22) NOT NULL,
  site_id INT UNSIGNED NOT NULL,
  type ENUM('banner','marquee') NOT NULL,
  title VARCHAR(80) NOT NULL,
  status ENUM('active','disabled') NOT NULL DEFAULT 'active',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_feed_site FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS feed_items (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  feed_id INT UNSIGNED NOT NULL,
  sort INT NOT NULL DEFAULT 0,
  media_id INT UNSIGNED NULL,
  text VARCHAR(300) NOT NULL DEFAULT '',
  pre_text VARCHAR(120) NOT NULL DEFAULT '',
  alt VARCHAR(200) NOT NULL DEFAULT '',
  link_type ENUM('none','url','page','post') NOT NULL DEFAULT 'none',
  ref_id INT UNSIGNED NULL,
  url VARCHAR(500) NULL,
  start_at DATE NULL,
  end_at DATE NULL,
  KEY idx_feed (feed_id),
  CONSTRAINT fk_fitem_feed FOREIGN KEY (feed_id) REFERENCES feeds(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 多站台元件管理
CREATE TABLE IF NOT EXISTS site_components (
  site_id INT UNSIGNED NOT NULL,
  component VARCHAR(40) NOT NULL,
  enabled TINYINT(1) NOT NULL DEFAULT 1,
  editor TINYINT(1) NOT NULL DEFAULT 1,
  render TINYINT(1) NOT NULL DEFAULT 1,
  synced_at DATETIME NULL,
  PRIMARY KEY (site_id, component),
  CONSTRAINT fk_sc_site FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 操作記錄：只新增，不提供修改與刪除
CREATE TABLE IF NOT EXISTS logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  sandbox_id CHAR(22) NOT NULL,
  site_id INT UNSIGNED NOT NULL,
  type ENUM('web','system') NOT NULL DEFAULT 'web',
  action ENUM('auth','io','restore','delete','create','update','other') NOT NULL,
  user_id INT UNSIGNED NULL,
  user_name VARCHAR(60) NOT NULL DEFAULT '',
  ip VARCHAR(45) NOT NULL DEFAULT '',
  url VARCHAR(300) NOT NULL DEFAULT '',
  target VARCHAR(200) NOT NULL DEFAULT '',
  message VARCHAR(300) NOT NULL,
  detail JSON NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_site_time (site_id, created_at),
  CONSTRAINT fk_logs_site FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS failed_jobs (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  sandbox_id CHAR(22) NOT NULL,
  site_id INT UNSIGNED NOT NULL,
  job VARCHAR(80) NOT NULL,
  reason VARCHAR(300) NOT NULL,
  failed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_fj_site FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
