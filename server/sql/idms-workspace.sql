-- IDMS schema for the existing MBS NOTES database.
-- The five *_idms tables are isolated from MBS/Kanban tables.
-- Safe to run repeatedly: existing rows and settings are not overwritten.

CREATE TABLE IF NOT EXISTS kd_claims_idms (
  claim_id VARCHAR(64) NOT NULL PRIMARY KEY,
  application_no VARCHAR(64) NULL,
  applicant VARCHAR(128) NULL,
  create_time DATETIME NULL,
  claim_date DATE NULL,
  claim_status INT NULL,
  status INT NULL,
  process_result INT NULL,
  approved TINYINT(1) NOT NULL DEFAULT 0,
  quantity INT NULL,
  labor_hour_price DECIMAL(18,2) NOT NULL DEFAULT 0,
  labor_hour_price_list DECIMAL(18,2) NOT NULL DEFAULT 0,
  hour_details_json LONGTEXT NULL,
  model_code VARCHAR(32) NULL,
  part_no VARCHAR(64) NULL,
  part_name VARCHAR(255) NULL,
  application_dep INT NULL,
  claim_part_type INT NULL,
  business_type INT NULL,
  brand_code VARCHAR(32) NULL,
  description TEXT NULL,
  raw_json LONGTEXT NULL,
  first_seen DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_seen DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_applicant (applicant),
  KEY idx_claim_date (claim_date),
  KEY idx_approved (approved),
  KEY idx_process_result (process_result),
  KEY idx_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS kd_claim_attachments_idms (
  file_id VARCHAR(64) NOT NULL PRIMARY KEY,
  claim_id VARCHAR(64) NULL,
  application_no VARCHAR(64) NULL,
  applicant VARCHAR(128) NULL,
  file_name VARCHAR(255) NULL,
  kind VARCHAR(32) NULL,
  relative_path VARCHAR(512) NULL,
  size_bytes BIGINT NULL,
  downloaded_at DATETIME NULL,
  KEY idx_att_app (application_no),
  KEY idx_att_claim (claim_id),
  KEY idx_att_applicant (applicant)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS analysts_idms (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  idms_name VARCHAR(128) NOT NULL UNIQUE,
  display_name VARCHAR(128) NOT NULL,
  enabled TINYINT(1) NOT NULL DEFAULT 1,
  sort_order INT NOT NULL DEFAULT 100
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS analytics_settings_idms (
  k VARCHAR(64) NOT NULL PRIMARY KEY,
  v TEXT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS collect_runs_idms (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  started_at DATETIME NOT NULL,
  finished_at DATETIME NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'running',
  trigger_type VARCHAR(16) NOT NULL DEFAULT 'schedule',
  message TEXT NULL,
  total_fetched INT NULL,
  new_claims INT NULL,
  updated_claims INT NULL,
  duration_ms INT NULL,
  KEY idx_started (started_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO analysts_idms (idms_name, display_name, enabled, sort_order) VALUES
  ('Andrey Belikov', 'Андрей Беликов', 1, 10),
  ('Cherchil Olga', 'Ольга Черчиль', 1, 20);

INSERT IGNORE INTO analytics_settings_idms (k, v) VALUES
  ('schedule_enabled', '1'),
  ('interval_value', '1'),
  ('interval_unit', 'days'),
  ('attachments_last_status', 'ok');
