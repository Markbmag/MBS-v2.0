-- Выполнить в локальной базе NOTES_NAME. Действующие записи и расписание сохраняются.
CREATE TABLE IF NOT EXISTS people (
  id           INT AUTO_INCREMENT PRIMARY KEY,
  idms_name    VARCHAR(128) NOT NULL UNIQUE COMMENT 'Имя в IDMS (поле Applicant)',
  display_name VARCHAR(128) NOT NULL COMMENT 'Как показывать в интерфейсе',
  enabled      TINYINT(1) NOT NULL DEFAULT 1,
  sort_order   INT NOT NULL DEFAULT 100
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS claims (
  claim_id        VARCHAR(64)  NOT NULL PRIMARY KEY COMMENT 'IDMS UUID заявки',
  application_no  VARCHAR(64)  NULL COMMENT 'Application No. (KDC...)',
  applicant       VARCHAR(128) NULL COMMENT 'Applicant = кто занёс',
  create_time     DATETIME     NULL COMMENT 'Дата/время занесения (UTC)',
  claim_date      DATE         NULL COMMENT 'Дата занесения (UTC), для периодов',
  claim_status    INT          NULL COMMENT 'Claim Status (1=Open, 2=Closed, NULL=-)',
  status          INT          NULL COMMENT 'Статус обработки (10=Factory confirmation ...)',
  process_result  INT          NULL COMMENT 'Process result (2=Agreed, 1=Return, 3=Reject ...)',
  approved        TINYINT(1)   NOT NULL DEFAULT 0 COMMENT '1 = Process result Agreed или стадия после согласования',
  quantity        INT          NULL,
  model_code      VARCHAR(32)  NULL,
  part_no         VARCHAR(64)  NULL,
  part_name       VARCHAR(255) NULL,
  application_dep INT          NULL,
  claim_part_type INT          NULL,
  business_type   INT          NULL,
  brand_code      VARCHAR(32)  NULL,
  description     TEXT         NULL,
  raw_json        LONGTEXT     NULL COMMENT 'Исходная запись из API IDMS',
  first_seen      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_seen       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_applicant (applicant),
  KEY idx_claim_date (claim_date),
  KEY idx_approved (approved),
  KEY idx_process_result (process_result),
  KEY idx_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS collect_runs (
  id             BIGINT AUTO_INCREMENT PRIMARY KEY,
  started_at     DATETIME     NOT NULL,
  finished_at    DATETIME     NULL,
  status         VARCHAR(16)  NOT NULL DEFAULT 'running' COMMENT 'running|ok|error',
  trigger_type   VARCHAR(16)  NOT NULL DEFAULT 'schedule' COMMENT 'schedule|manual|startup',
  message        TEXT         NULL,
  total_fetched  INT          NULL,
  new_claims     INT          NULL,
  updated_claims INT          NULL,
  duration_ms    INT          NULL,
  KEY idx_started (started_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS settings (
  k VARCHAR(64)  NOT NULL PRIMARY KEY,
  v TEXT         NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS claim_attachments (
  file_id VARCHAR(64) PRIMARY KEY, claim_id VARCHAR(64), application_no VARCHAR(64),
  applicant VARCHAR(128), file_name VARCHAR(255), kind VARCHAR(32), relative_path VARCHAR(512),
  size_bytes BIGINT, downloaded_at DATETIME, KEY idx_att_app (application_no), KEY idx_att_claim (claim_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS idms_attachment_scans (
  claim_id VARCHAR(64) PRIMARY KEY, source_seen DATETIME NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
