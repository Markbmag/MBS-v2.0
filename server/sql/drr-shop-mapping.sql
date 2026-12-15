-- Выполнить в базе NOTES. Уже настроенный справочник сохраняется.
SET @new_mapping = NOT EXISTS (SELECT 1 FROM information_schema.tables
 WHERE table_schema=DATABASE() AND table_name='brigade_shop_mapping');
CREATE TABLE IF NOT EXISTS brigade_shop_mapping (
  brigade_name VARCHAR(255) NOT NULL,
  shop ENUM('AS','BS','PS','LS') NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (brigade_name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Привязка бригады к цеху для цехового DRR. Заменяет part_defect_shop_mapping.';
INSERT INTO brigade_shop_mapping (brigade_name, shop)
SELECT b.name, initial.shop FROM (


SELECT 'BS Final Line' AS name, 'BS' AS shop
UNION ALL
SELECT 'CHASSIS_3' AS name, 'AS' AS shop
UNION ALL
SELECT 'Trim 1' AS name, 'AS' AS shop
UNION ALL
SELECT 'EG/SUB' AS name, 'AS' AS shop
UNION ALL
SELECT 'Trim 4/IP' AS name, 'AS' AS shop
UNION ALL
SELECT 'Камера окраски' AS name, 'PS' AS shop
UNION ALL
SELECT 'Trim 2' AS name, 'AS' AS shop
UNION ALL
SELECT 'CHASSIS_6' AS name, 'AS' AS shop
UNION ALL
SELECT 'CHASSIS_1' AS name, 'AS' AS shop
UNION ALL
SELECT 'Все цеха' AS name, 'AS' AS shop
UNION ALL
SELECT 'Р100' AS name, 'AS' AS shop
UNION ALL
SELECT 'Sealer' AS name, 'PS' AS shop
UNION ALL
SELECT 'DOORS' AS name, 'AS' AS shop
UNION ALL
SELECT 'Trim 3' AS name, 'AS' AS shop
UNION ALL
SELECT 'DOOR 1' AS name, 'AS' AS shop
UNION ALL
SELECT 'BS Floor' AS name, 'BS' AS shop
UNION ALL
SELECT 'CHASSIS_2' AS name, 'AS' AS shop
UNION ALL
SELECT 'BS Final' AS name, 'BS' AS shop
UNION ALL
SELECT 'F1' AS name, 'AS' AS shop
UNION ALL
SELECT 'Цех Окраски' AS name, 'PS' AS shop
UNION ALL
SELECT 'DOOR 2' AS name, 'AS' AS shop
UNION ALL
SELECT 'BS Main Welding Line' AS name, 'BS' AS shop
UNION ALL
SELECT 'ст. Полировки' AS name, 'PS' AS shop
UNION ALL
SELECT 'CHASSIS_4' AS name, 'AS' AS shop
UNION ALL
SELECT 'CHASSIS_5' AS name, 'AS' AS shop
UNION ALL
SELECT 'Цех сварки' AS name, 'BS' AS shop
UNION ALL
SELECT 'F2' AS name, 'AS' AS shop
UNION ALL
SELECT 'RS/FS' AS name, 'AS' AS shop
UNION ALL
SELECT 'PT&ED Line' AS name, 'AS' AS shop
UNION ALL
SELECT 'ED Sanding - TCP' AS name, 'PS' AS shop
UNION ALL
SELECT 'PT Line - TCP - Камера окраски' AS name, 'AS' AS shop
UNION ALL
SELECT 'PS' AS name, 'PS' AS shop
UNION ALL
SELECT 'DJ' AS name, 'AS' AS shop
) initial JOIN brigades b ON CONVERT(TRIM(b.name) USING utf8mb4) COLLATE utf8mb4_unicode_ci = initial.name WHERE @new_mapping;
