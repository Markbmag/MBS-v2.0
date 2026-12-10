-- MySQL 8.0.46. DBeaver: выполнить весь скрипт в существующей базе mbs.
USE `mbs`;

CREATE TABLE IF NOT EXISTS `mbs_app_settings` (
  `key` varchar(64) NOT NULL,
  `value` text NOT NULL,
  `secret` text,
  `updated_at` double NOT NULL,
  `updated_by` varchar(64) DEFAULT NULL,
  PRIMARY KEY (`key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `mbs_audit_log` (
  `id` int NOT NULL AUTO_INCREMENT,
  `ts` double NOT NULL,
  `username` varchar(64) DEFAULT NULL,
  `action` varchar(32) NOT NULL,
  `connection` varchar(64) DEFAULT NULL,
  `phrase` varchar(200) DEFAULT NULL,
  `options` text,
  `status` varchar(16) DEFAULT NULL,
  `found` int DEFAULT NULL,
  `error_count` int DEFAULT NULL,
  `duration_sec` double DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `ix_audit_log_username_ts` (`username`,`ts`),
  KEY `ix_audit_log_ts` (`ts`),
  KEY `ix_audit_log_action_ts` (`action`,`ts`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `mbs_collections` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(120) NOT NULL,
  `description` text,
  `parent_id` int DEFAULT NULL,
  `owner_id` int DEFAULT NULL,
  `personal_owner_id` int DEFAULT NULL,
  `archived` tinyint(1) NOT NULL,
  `created_at` double NOT NULL,
  `updated_at` double NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `personal_owner_id` (`personal_owner_id`),
  KEY `ix_collections_parent_id` (`parent_id`),
  CONSTRAINT `mbs_collections_ibfk_1` FOREIGN KEY (`parent_id`) REFERENCES `mbs_collections` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `mbs_connections` (
  `id` int NOT NULL AUTO_INCREMENT,
  `slug` varchar(64) NOT NULL,
  `label` varchar(120) NOT NULL,
  `engine` varchar(16) NOT NULL,
  `host` varchar(255) DEFAULT NULL,
  `port` int DEFAULT NULL,
  `username` varchar(128) DEFAULT NULL,
  `password_enc` text,
  `db_name` varchar(500) NOT NULL,
  `db_schema` varchar(128) DEFAULT NULL,
  `id_hints` varchar(500) NOT NULL,
  `created_by` varchar(64) DEFAULT NULL,
  `created_at` double NOT NULL,
  `updated_at` double NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `slug` (`slug`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `mbs_content_versions` (
  `id` int NOT NULL AUTO_INCREMENT,
  `item_type` varchar(16) NOT NULL,
  `item_id` int NOT NULL,
  `version` int NOT NULL,
  `data` text NOT NULL,
  `summary` varchar(300) DEFAULT NULL,
  `saved_by` varchar(64) DEFAULT NULL,
  `saved_at` double NOT NULL,
  PRIMARY KEY (`id`),
  KEY `ix_content_versions_item` (`item_type`,`item_id`,`version`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `mbs_destinations` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(120) NOT NULL,
  `kind` varchar(16) NOT NULL,
  `config` text NOT NULL,
  `secret` text NOT NULL,
  `created_at` double NOT NULL,
  `created_by` varchar(64) DEFAULT NULL,
  `updated_at` double NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `mbs_favorites` (
  `user_id` int NOT NULL,
  `item_type` varchar(16) NOT NULL,
  `item_id` int NOT NULL,
  `created_at` double NOT NULL,
  PRIMARY KEY (`user_id`,`item_type`,`item_id`),
  KEY `ix_favorites_item` (`item_type`,`item_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `mbs_field_metadata` (
  `id` int NOT NULL AUTO_INCREMENT,
  `connection` varchar(64) NOT NULL,
  `table_name` varchar(255) NOT NULL,
  `column_name` varchar(255) NOT NULL,
  `display_name` varchar(200) DEFAULT NULL,
  `description` text,
  `semantic_type` varchar(32) DEFAULT NULL,
  `format` text,
  `hidden` tinyint(1) NOT NULL,
  `parse_as_date` tinyint(1) NOT NULL,
  `updated_at` double NOT NULL,
  `updated_by` varchar(64) DEFAULT NULL,
  `translations` text,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_field_metadata_column` (`connection`,`table_name`,`column_name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `mbs_glossary_terms` (
  `id` int NOT NULL AUTO_INCREMENT,
  `term` varchar(120) NOT NULL,
  `definition` text NOT NULL,
  `translations` text,
  `synonyms` text,
  `related` text,
  `archived` tinyint(1) NOT NULL,
  `created_at` double NOT NULL,
  `updated_at` double NOT NULL,
  `updated_by` varchar(64) DEFAULT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `mbs_group_members` (
  `group_id` int NOT NULL,
  `user_id` int NOT NULL,
  PRIMARY KEY (`group_id`,`user_id`),
  KEY `ix_group_members_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `mbs_groups` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(64) NOT NULL,
  `description` text,
  `connections` varchar(500) NOT NULL,
  `created_at` double NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `name` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `mbs_item_views` (
  `user_id` int NOT NULL,
  `item_type` varchar(16) NOT NULL,
  `item_id` int NOT NULL,
  `viewed_at` double NOT NULL,
  PRIMARY KEY (`user_id`,`item_type`,`item_id`),
  KEY `ix_item_views_user_viewed` (`user_id`,`viewed_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `mbs_kanban_activity` (
  `id` int NOT NULL AUTO_INCREMENT,
  `board_id` int NOT NULL,
  `card_id` int DEFAULT NULL,
  `user_id` int DEFAULT NULL,
  `action` varchar(40) NOT NULL,
  `details` text,
  `created_at` double NOT NULL,
  PRIMARY KEY (`id`),
  KEY `ix_kanban_activity_card_time` (`card_id`,`created_at`),
  KEY `ix_kanban_activity_board_time` (`board_id`,`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `mbs_kanban_boards` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(120) NOT NULL,
  `description` text,
  `color` varchar(16) DEFAULT NULL,
  `owner_id` int NOT NULL,
  `archived` tinyint(1) NOT NULL,
  `created_at` double NOT NULL,
  `updated_at` double NOT NULL,
  `updated_by` varchar(64) DEFAULT NULL,
  `private` tinyint(1) NOT NULL DEFAULT '0',
  `done_keep_days` int DEFAULT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `mbs_kanban_card_assignees` (
  `card_id` int NOT NULL,
  `user_id` int NOT NULL,
  PRIMARY KEY (`card_id`,`user_id`),
  KEY `ix_kanban_card_assignees_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `mbs_kanban_card_labels` (
  `card_id` int NOT NULL,
  `label_id` int NOT NULL,
  PRIMARY KEY (`card_id`,`label_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `mbs_metrics` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(120) NOT NULL,
  `description` text,
  `connection` varchar(64) NOT NULL,
  `table_name` varchar(255) NOT NULL,
  `definition` text NOT NULL,
  `format` text,
  `archived` tinyint(1) NOT NULL,
  `created_at` double NOT NULL,
  `updated_at` double NOT NULL,
  `updated_by` varchar(64) DEFAULT NULL,
  `translations` text,
  PRIMARY KEY (`id`),
  KEY `ix_metrics_connection` (`connection`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `mbs_relationships` (
  `id` int NOT NULL AUTO_INCREMENT,
  `connection` varchar(64) NOT NULL,
  `from_table` varchar(255) NOT NULL,
  `from_columns` text NOT NULL,
  `to_table` varchar(255) NOT NULL,
  `to_columns` text NOT NULL,
  `created_at` double NOT NULL,
  `created_by` varchar(64) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `ix_relationships_connection` (`connection`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `mbs_row_rules` (
  `id` int NOT NULL AUTO_INCREMENT,
  `group_id` int NOT NULL,
  `connection` varchar(64) NOT NULL,
  `table_name` varchar(255) NOT NULL,
  `column_name` varchar(255) NOT NULL,
  `values` text NOT NULL,
  `created_at` double NOT NULL,
  `created_by` varchar(64) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `ix_row_rules_group_id` (`group_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `mbs_sessions` (
  `token_hash` varchar(64) NOT NULL,
  `user_id` int NOT NULL,
  `created_at` double NOT NULL,
  `expires_at` double NOT NULL,
  PRIMARY KEY (`token_hash`),
  KEY `ix_sessions_expires_at` (`expires_at`),
  KEY `ix_sessions_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `mbs_share_links` (
  `id` int NOT NULL AUTO_INCREMENT,
  `kind` varchar(8) NOT NULL,
  `target_type` varchar(16) NOT NULL,
  `target_id` int NOT NULL,
  `token_hash` varchar(64) DEFAULT NULL,
  `token_enc` text,
  `password_hash` varchar(255) DEFAULT NULL,
  `expires_at` double DEFAULT NULL,
  `allow_download` tinyint(1) NOT NULL,
  `settings` text NOT NULL,
  `created_by` varchar(64) DEFAULT NULL,
  `created_at` double NOT NULL,
  `revoked_at` double DEFAULT NULL,
  `last_used_at` double DEFAULT NULL,
  `views` int NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `token_hash` (`token_hash`),
  KEY `ix_share_links_target_id` (`target_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `mbs_subscription_runs` (
  `id` int NOT NULL AUTO_INCREMENT,
  `subscription_id` int NOT NULL,
  `trigger` varchar(16) NOT NULL,
  `started_at` double NOT NULL,
  `finished_at` double DEFAULT NULL,
  `status` varchar(16) NOT NULL,
  `detail` text,
  PRIMARY KEY (`id`),
  KEY `ix_subscription_runs_subscription_id` (`subscription_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `mbs_subscriptions` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(200) NOT NULL,
  `target_type` varchar(16) NOT NULL,
  `target_id` int NOT NULL,
  `owner_id` int NOT NULL,
  `schedule` text NOT NULL,
  `recipients` text NOT NULL,
  `options` text NOT NULL,
  `alert` text,
  `enabled` tinyint(1) NOT NULL,
  `next_run_at` double DEFAULT NULL,
  `last_run_at` double DEFAULT NULL,
  `last_status` varchar(16) DEFAULT NULL,
  `last_error` text,
  `created_at` double NOT NULL,
  `updated_at` double NOT NULL,
  PRIMARY KEY (`id`),
  KEY `ix_subscriptions_owner_id` (`owner_id`),
  KEY `ix_subscriptions_target_id` (`target_id`),
  KEY `ix_subscriptions_next_run_at` (`next_run_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `mbs_table_metadata` (
  `id` int NOT NULL AUTO_INCREMENT,
  `connection` varchar(64) NOT NULL,
  `table_name` varchar(255) NOT NULL,
  `display_name` varchar(200) DEFAULT NULL,
  `description` text,
  `translations` text,
  `updated_at` double NOT NULL,
  `updated_by` varchar(64) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_table_metadata_table` (`connection`,`table_name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `mbs_users` (
  `id` int NOT NULL AUTO_INCREMENT,
  `username` varchar(64) NOT NULL,
  `password_hash` varchar(255) NOT NULL,
  `role` varchar(16) NOT NULL,
  `is_active` tinyint(1) NOT NULL,
  `allowed_connections` varchar(500) NOT NULL,
  `created_at` double NOT NULL,
  `email` varchar(254) DEFAULT NULL,
  `last_login_at` double DEFAULT NULL,
  `prefs` text,
  PRIMARY KEY (`id`),
  UNIQUE KEY `username` (`username`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `mbs_dashboards` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(200) NOT NULL,
  `description` text,
  `collection_id` int NOT NULL,
  `owner_id` int DEFAULT NULL,
  `archived` tinyint(1) NOT NULL,
  `filters` text NOT NULL,
  `tabs` text NOT NULL,
  `settings` text NOT NULL,
  `import_key` varchar(120) DEFAULT NULL,
  `created_at` double NOT NULL,
  `updated_at` double NOT NULL,
  `updated_by` varchar(64) DEFAULT NULL,
  `verified_by` varchar(64) DEFAULT NULL,
  `verified_at` double DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `import_key` (`import_key`),
  KEY `ix_dashboards_collection_id` (`collection_id`),
  KEY `ix_dashboards_archived_updated_at` (`archived`,`updated_at`),
  CONSTRAINT `mbs_dashboards_ibfk_1` FOREIGN KEY (`collection_id`) REFERENCES `mbs_collections` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `mbs_datasets` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(200) NOT NULL,
  `description` text,
  `collection_id` int NOT NULL,
  `owner_id` int DEFAULT NULL,
  `archived` tinyint(1) NOT NULL,
  `file` varchar(80) NOT NULL,
  `columns` text NOT NULL,
  `row_count` int NOT NULL,
  `size_bytes` int NOT NULL,
  `source_name` varchar(255) DEFAULT NULL,
  `source_format` varchar(16) NOT NULL,
  `created_at` double NOT NULL,
  `updated_at` double NOT NULL,
  `updated_by` varchar(64) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `ix_datasets_archived_updated_at` (`archived`,`updated_at`),
  KEY `ix_datasets_collection_id` (`collection_id`),
  CONSTRAINT `mbs_datasets_ibfk_1` FOREIGN KEY (`collection_id`) REFERENCES `mbs_collections` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `mbs_kanban_board_members` (
  `id` int NOT NULL AUTO_INCREMENT,
  `board_id` int NOT NULL,
  `user_id` int DEFAULT NULL,
  `group_id` int DEFAULT NULL,
  `role` varchar(8) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `ix_kanban_board_members_board_id` (`board_id`),
  CONSTRAINT `mbs_kanban_board_members_ibfk_1` FOREIGN KEY (`board_id`) REFERENCES `mbs_kanban_boards` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `mbs_kanban_columns` (
  `id` int NOT NULL AUTO_INCREMENT,
  `board_id` int NOT NULL,
  `name` varchar(80) NOT NULL,
  `color` varchar(16) DEFAULT NULL,
  `position` double NOT NULL,
  `is_done` tinyint(1) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `ix_kanban_columns_board_id` (`board_id`),
  CONSTRAINT `mbs_kanban_columns_ibfk_1` FOREIGN KEY (`board_id`) REFERENCES `mbs_kanban_boards` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `mbs_kanban_labels` (
  `id` int NOT NULL AUTO_INCREMENT,
  `board_id` int NOT NULL,
  `name` varchar(60) NOT NULL,
  `color` varchar(16) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `ix_kanban_labels_board_id` (`board_id`),
  CONSTRAINT `mbs_kanban_labels_ibfk_1` FOREIGN KEY (`board_id`) REFERENCES `mbs_kanban_boards` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `mbs_permissions` (
  `id` int NOT NULL AUTO_INCREMENT,
  `collection_id` int NOT NULL,
  `user_id` int DEFAULT NULL,
  `role` varchar(16) DEFAULT NULL,
  `level` varchar(8) NOT NULL,
  `group_id` int DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `ix_permissions_collection_id` (`collection_id`),
  KEY `ix_permissions_group_id` (`group_id`),
  KEY `ix_permissions_user_id` (`user_id`),
  CONSTRAINT `mbs_permissions_ibfk_1` FOREIGN KEY (`collection_id`) REFERENCES `mbs_collections` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `mbs_questions` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(200) NOT NULL,
  `description` text,
  `collection_id` int NOT NULL,
  `connection` varchar(64) NOT NULL,
  `kind` varchar(16) NOT NULL,
  `spec` text NOT NULL,
  `viz` text,
  `parameters` text NOT NULL,
  `owner_id` int DEFAULT NULL,
  `archived` tinyint(1) NOT NULL,
  `import_key` varchar(120) DEFAULT NULL,
  `created_at` double NOT NULL,
  `updated_at` double NOT NULL,
  `updated_by` varchar(64) DEFAULT NULL,
  `model` tinyint(1) NOT NULL,
  `verified_by` varchar(64) DEFAULT NULL,
  `verified_at` double DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `import_key` (`import_key`),
  KEY `ix_questions_archived_updated_at` (`archived`,`updated_at`),
  KEY `ix_questions_collection_id` (`collection_id`),
  CONSTRAINT `mbs_questions_ibfk_1` FOREIGN KEY (`collection_id`) REFERENCES `mbs_collections` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `mbs_dashboard_cards` (
  `id` int NOT NULL AUTO_INCREMENT,
  `dashboard_id` int NOT NULL,
  `card_key` varchar(40) NOT NULL,
  `tab` varchar(40) DEFAULT NULL,
  `kind` varchar(16) NOT NULL,
  `question_id` int DEFAULT NULL,
  `layout` text NOT NULL,
  `viz` text,
  `mappings` text NOT NULL,
  `text` text,
  `title` varchar(200) DEFAULT NULL,
  `position` int NOT NULL,
  PRIMARY KEY (`id`),
  KEY `ix_dashboard_cards_dashboard_id` (`dashboard_id`),
  KEY `ix_dashboard_cards_question_id` (`question_id`),
  CONSTRAINT `mbs_dashboard_cards_ibfk_1` FOREIGN KEY (`dashboard_id`) REFERENCES `mbs_dashboards` (`id`),
  CONSTRAINT `mbs_dashboard_cards_ibfk_2` FOREIGN KEY (`question_id`) REFERENCES `mbs_questions` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `mbs_kanban_cards` (
  `id` int NOT NULL AUTO_INCREMENT,
  `board_id` int NOT NULL,
  `column_id` int NOT NULL,
  `title` varchar(300) NOT NULL,
  `description` text,
  `priority` varchar(8) NOT NULL,
  `start_date` varchar(10) DEFAULT NULL,
  `due_date` varchar(10) DEFAULT NULL,
  `position` double NOT NULL,
  `archived` tinyint(1) NOT NULL,
  `completed_at` double DEFAULT NULL,
  `repeat_rule` varchar(16) DEFAULT NULL,
  `created_by` int DEFAULT NULL,
  `created_at` double NOT NULL,
  `updated_at` double NOT NULL,
  `updated_by` varchar(64) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `column_id` (`column_id`),
  KEY `ix_kanban_cards_board_column` (`board_id`,`column_id`,`position`),
  CONSTRAINT `mbs_kanban_cards_ibfk_1` FOREIGN KEY (`board_id`) REFERENCES `mbs_kanban_boards` (`id`),
  CONSTRAINT `mbs_kanban_cards_ibfk_2` FOREIGN KEY (`column_id`) REFERENCES `mbs_kanban_columns` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `mbs_kanban_attachments` (
  `id` int NOT NULL AUTO_INCREMENT,
  `card_id` int NOT NULL,
  `filename` varchar(255) NOT NULL,
  `content_type` varchar(100) NOT NULL,
  `size` int NOT NULL,
  `file` varchar(80) NOT NULL,
  `thumb` varchar(80) DEFAULT NULL,
  `uploaded_by` int DEFAULT NULL,
  `created_at` double NOT NULL,
  PRIMARY KEY (`id`),
  KEY `ix_kanban_attachments_card_id` (`card_id`),
  CONSTRAINT `mbs_kanban_attachments_ibfk_1` FOREIGN KEY (`card_id`) REFERENCES `mbs_kanban_cards` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `mbs_kanban_card_links` (
  `id` int NOT NULL AUTO_INCREMENT,
  `card_id` int NOT NULL,
  `kind` varchar(16) NOT NULL,
  `target_id` int NOT NULL,
  `added_by` int DEFAULT NULL,
  `created_at` double NOT NULL,
  PRIMARY KEY (`id`),
  KEY `ix_kanban_card_links_card_id` (`card_id`),
  CONSTRAINT `mbs_kanban_card_links_ibfk_1` FOREIGN KEY (`card_id`) REFERENCES `mbs_kanban_cards` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `mbs_kanban_card_names` (
  `card_id` int NOT NULL,
  `name` varchar(80) NOT NULL,
  `position` int NOT NULL DEFAULT '0',
  PRIMARY KEY (`card_id`,`name`),
  CONSTRAINT `mbs_kanban_card_names_ibfk_1` FOREIGN KEY (`card_id`) REFERENCES `mbs_kanban_cards` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `mbs_kanban_checklist_items` (
  `id` int NOT NULL AUTO_INCREMENT,
  `card_id` int NOT NULL,
  `text` varchar(500) NOT NULL,
  `done` tinyint(1) NOT NULL,
  `done_by` varchar(64) DEFAULT NULL,
  `done_at` double DEFAULT NULL,
  `position` double NOT NULL,
  `created_at` double NOT NULL,
  PRIMARY KEY (`id`),
  KEY `ix_kanban_checklist_items_card_id` (`card_id`),
  CONSTRAINT `mbs_kanban_checklist_items_ibfk_1` FOREIGN KEY (`card_id`) REFERENCES `mbs_kanban_cards` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `mbs_kanban_comments` (
  `id` int NOT NULL AUTO_INCREMENT,
  `card_id` int NOT NULL,
  `user_id` int NOT NULL,
  `body` text NOT NULL,
  `created_at` double NOT NULL,
  `edited_at` double DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `ix_kanban_comments_card_id` (`card_id`),
  CONSTRAINT `mbs_kanban_comments_ibfk_1` FOREIGN KEY (`card_id`) REFERENCES `mbs_kanban_cards` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
