-- NEW EMPTY DATABASE ONLY. Do not apply to an existing installation.
CREATE DATABASE IF NOT EXISTS sas_fie CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE sas_fie;
/*
 Navicat Premium Dump SQL

 Source Server         : mariadb
 Source Server Type    : MariaDB
 Source Server Version : 120302 (12.3.2-MariaDB)
 Source Host           : localhost:3308
 Source Schema         : sas_fie

 Target Server Type    : MariaDB
 Target Server Version : 120302 (12.3.2-MariaDB)
 File Encoding         : 65001

 Date: 05/11/2026 16:31:44
*/

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

-- ----------------------------
-- Table structure for administrators
-- ----------------------------
CREATE TABLE `administrators`  (
  `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT COMMENT 'Internal administrator ID',
  `username` varchar(80) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'Unique username used for administrative access',
  `name` varchar(150) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'Administrator full name',
  `email` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'Unique email used for administrative access',
  `password` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'Password hash; never store the plain-text password',
  `is_active` tinyint(1) NOT NULL DEFAULT 1 COMMENT 'Whether this administrator account may access restricted options',
  `creation` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  `update` datetime(3) NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`) USING BTREE,
  UNIQUE INDEX `_administrators_uk_username`(`username` ASC) USING BTREE,
  UNIQUE INDEX `_administrators_uk_email`(`email` ASC) USING BTREE
) ENGINE = InnoDB AUTO_INCREMENT = 2 CHARACTER SET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = 'Administrators authorized to access restricted system options' ROW_FORMAT = Dynamic;

-- ----------------------------
-- Records of administrators
-- ----------------------------
INSERT INTO `administrators` VALUES (1, 'alarma_sismica', 'Administrador SAS-FIE', 'alarma_sismica@sasfie.local', '$argon2id$v=19$m=65536,t=4,p=1$dXdsaG8vbEZhMU8uTTI2OA$B968G6y7/dCSrDttQUKiD8nn8+Efg+pQJdOQW/EK5cM', 1, '2026-10-14 13:26:44.096', NULL);

-- ----------------------------
-- Table structure for alert_deliveries
-- ----------------------------
CREATE TABLE `alert_deliveries`  (
  `id` bigint(20) UNSIGNED NOT NULL AUTO_INCREMENT COMMENT 'Internal alert delivery ID',
  `seismic_event_id` bigint(20) UNSIGNED NOT NULL COMMENT 'Foreign key to seismic_events',
  `device_id` int(10) UNSIGNED NOT NULL COMMENT 'Destination alarm node/device',
  `delivery_status_id` smallint(5) UNSIGNED NOT NULL COMMENT 'Foreign key to alert_delivery_statuses',
  `payload` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'Payload sent to the device',
  `attempts` smallint(5) UNSIGNED NOT NULL DEFAULT 0 COMMENT 'Number of transmission attempts',
  `queued_at` datetime(3) NOT NULL DEFAULT current_timestamp(3) COMMENT 'Date and time when delivery was queued',
  `sent_at` datetime(3) NULL DEFAULT NULL COMMENT 'Date and time when the message was sent',
  `acknowledged_at` datetime(3) NULL DEFAULT NULL COMMENT 'Date and time when the device acknowledged the alert',
  `failure_reason` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL DEFAULT NULL COMMENT 'Failure details when applicable',
  `creation` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  `update` datetime(3) NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`) USING BTREE,
  UNIQUE INDEX `_alert_deliveries_uk_event_device`(`seismic_event_id` ASC, `device_id` ASC) USING BTREE,
  INDEX `_alert_deliveries_ix_status_id`(`delivery_status_id` ASC) USING BTREE,
  INDEX `_alert_deliveries_ix_device_queued_at`(`device_id` ASC, `queued_at` ASC) USING BTREE,
  CONSTRAINT `_alert_deliveries_fk_devices` FOREIGN KEY (`device_id`) REFERENCES `devices` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `_alert_deliveries_fk_events` FOREIGN KEY (`seismic_event_id`) REFERENCES `seismic_events` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `_alert_deliveries_fk_statuses` FOREIGN KEY (`delivery_status_id`) REFERENCES `alert_delivery_statuses` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `_alert_deliveries_ck_dates` CHECK ((`sent_at` is null or `sent_at` >= `queued_at`) and (`acknowledged_at` is null or `sent_at` is not null and `acknowledged_at` >= `sent_at`))
) ENGINE = InnoDB AUTO_INCREMENT = 1 CHARACTER SET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = 'Per-device delivery and acknowledgement tracking for distributed alerts' ROW_FORMAT = Dynamic;

-- ----------------------------
-- Records of alert_deliveries
-- ----------------------------

-- ----------------------------
-- Table structure for alert_delivery_statuses
-- ----------------------------
CREATE TABLE `alert_delivery_statuses`  (
  `id` smallint(5) UNSIGNED NOT NULL AUTO_INCREMENT COMMENT 'Internal delivery status ID',
  `key` varchar(30) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'Stable application key',
  `name` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'Delivery status name',
  `description` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL DEFAULT NULL COMMENT 'Delivery status description',
  `is_terminal` tinyint(1) NOT NULL DEFAULT 0 COMMENT 'Whether this state ends the delivery lifecycle',
  `is_active` tinyint(1) NOT NULL DEFAULT 1,
  `creation` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  `update` datetime(3) NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`) USING BTREE,
  UNIQUE INDEX `_alert_delivery_statuses_uk_key`(`key` ASC) USING BTREE,
  UNIQUE INDEX `_alert_delivery_statuses_uk_name`(`name` ASC) USING BTREE
) ENGINE = InnoDB AUTO_INCREMENT = 6 CHARACTER SET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = 'Catalog of alert delivery lifecycle statuses' ROW_FORMAT = Dynamic;

-- ----------------------------
-- Records of alert_delivery_statuses
-- ----------------------------
INSERT INTO `alert_delivery_statuses` VALUES (1, 'PENDING', 'Pendiente', 'Delivery is waiting to be processed.', 0, 1, '2026-06-15 02:38:26.925', NULL);
INSERT INTO `alert_delivery_statuses` VALUES (2, 'SENT', 'Enviada', 'Alert message was sent to the destination.', 0, 1, '2026-06-15 02:38:26.925', NULL);
INSERT INTO `alert_delivery_statuses` VALUES (3, 'ACKNOWLEDGED', 'Confirmada', 'Destination acknowledged alert reception.', 1, 1, '2026-06-15 02:38:26.925', NULL);
INSERT INTO `alert_delivery_statuses` VALUES (4, 'FAILED', 'Fallida', 'Delivery failed after processing.', 1, 1, '2026-06-15 02:38:26.925', NULL);
INSERT INTO `alert_delivery_statuses` VALUES (5, 'EXPIRED', 'Expirada', 'Delivery was not completed within the allowed time.', 1, 1, '2026-06-15 02:38:26.925', NULL);

-- ----------------------------
-- Table structure for alert_levels
-- ----------------------------
CREATE TABLE `alert_levels`  (
  `id` smallint(5) UNSIGNED NOT NULL AUTO_INCREMENT COMMENT 'Internal alert level ID',
  `key` varchar(30) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'Stable application key',
  `name` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'Human-readable alert level name',
  `severity_rank` tinyint(3) UNSIGNED NOT NULL COMMENT 'Ordering value; greater means more severe',
  `description` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL DEFAULT NULL COMMENT 'Alert level description',
  `font_color` char(7) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL DEFAULT NULL COMMENT 'Optional hexadecimal foreground color, e.g. #FFFFFF',
  `background_color` char(7) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL DEFAULT NULL COMMENT 'Optional hexadecimal background color, e.g. #FF0000',
  `is_active` tinyint(1) NOT NULL DEFAULT 1 COMMENT 'Whether this catalog entry can be used',
  `creation` datetime(3) NOT NULL DEFAULT current_timestamp(3) COMMENT 'Creation date and time',
  `update` datetime(3) NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP COMMENT 'Last update date and time',
  PRIMARY KEY (`id`) USING BTREE,
  UNIQUE INDEX `_alert_levels_uk_key`(`key` ASC) USING BTREE,
  UNIQUE INDEX `_alert_levels_uk_name`(`name` ASC) USING BTREE,
  UNIQUE INDEX `_alert_levels_uk_severity_rank`(`severity_rank` ASC) USING BTREE,
  CONSTRAINT `_alert_levels_ck_font_color` CHECK (`font_color` is null or `font_color` regexp '^#[0-9A-Fa-f]{6}$'),
  CONSTRAINT `_alert_levels_ck_background_color` CHECK (`background_color` is null or `background_color` regexp '^#[0-9A-Fa-f]{6}$')
) ENGINE = InnoDB AUTO_INCREMENT = 6 CHARACTER SET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = 'Catalog of alert severity levels' ROW_FORMAT = Dynamic;

-- ----------------------------
-- Records of alert_levels
-- ----------------------------
INSERT INTO `alert_levels` VALUES (1, 'NONE', 'Sin alerta', 0, 'No operational alert is active.', '#FFFFFF', '#5A5A5A', 1, '2026-06-15 02:38:26.918', NULL);
INSERT INTO `alert_levels` VALUES (2, 'INFORMATION', 'Informativa', 1, 'Informational notification without immediate action.', '#001018', '#00D9FF', 1, '2026-06-15 02:38:26.918', NULL);
INSERT INTO `alert_levels` VALUES (3, 'PRE_ALERT', 'Prealerta', 2, 'Potential seismic event under validation.', '#111111', '#FFD54F', 1, '2026-06-15 02:38:26.918', NULL);
INSERT INTO `alert_levels` VALUES (4, 'ALERT', 'Alerta', 3, 'Confirmed event requiring activation of distributed alarms.', '#FFFFFF', '#FF6D00', 1, '2026-06-15 02:38:26.918', NULL);
INSERT INTO `alert_levels` VALUES (5, 'EMERGENCY', 'Emergencia', 4, 'Highest severity level requiring immediate action.', '#FFFFFF', '#D50000', 1, '2026-06-15 02:38:26.918', NULL);

-- ----------------------------
-- Table structure for alert_subscribers
-- ----------------------------
CREATE TABLE `alert_subscribers`  (
  `id` bigint(20) UNSIGNED NOT NULL AUTO_INCREMENT COMMENT 'Internal alert subscriber ID',
  `phone_number` varchar(20) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'Telephone number used to send alerts through WhatsApp, preferably in international format',
  `email` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'Email address used to send alert notifications',
  `is_active` tinyint(1) NOT NULL DEFAULT 1 COMMENT 'Whether this subscriber should continue receiving alerts',
  `creation` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  `update` datetime(3) NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`) USING BTREE,
  UNIQUE INDEX `_alert_subscribers_uk_phone_number`(`phone_number` ASC) USING BTREE,
  UNIQUE INDEX `_alert_subscribers_uk_email`(`email` ASC) USING BTREE
) ENGINE = InnoDB AUTO_INCREMENT = 1 CHARACTER SET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = 'Public subscribers who receive seismic alerts through WhatsApp and email' ROW_FORMAT = Dynamic;

-- ----------------------------
-- Records of alert_subscribers
-- ----------------------------

-- ----------------------------
-- Table structure for confirmation_sources
-- ----------------------------
CREATE TABLE `confirmation_sources`  (
  `id` smallint(5) UNSIGNED NOT NULL AUTO_INCREMENT COMMENT 'Internal confirmation source ID',
  `key` varchar(40) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'Stable application key',
  `name` varchar(150) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'External or internal confirmation source name',
  `description` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL DEFAULT NULL COMMENT 'Source description',
  `is_active` tinyint(1) NOT NULL DEFAULT 1,
  `creation` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  `update` datetime(3) NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`) USING BTREE,
  UNIQUE INDEX `_confirmation_sources_uk_key`(`key` ASC) USING BTREE,
  UNIQUE INDEX `_confirmation_sources_uk_name`(`name` ASC) USING BTREE
) ENGINE = InnoDB AUTO_INCREMENT = 4 CHARACTER SET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = 'Catalog of organizations, systems or operators that may confirm an event' ROW_FORMAT = Dynamic;

-- ----------------------------
-- Records of confirmation_sources
-- ----------------------------
INSERT INTO `confirmation_sources` VALUES (1, 'MANUAL_OPERATOR', 'Operador del sistema', 'Manual confirmation performed by an authorized operator.', 1, '2026-06-15 02:38:26.928', NULL);
INSERT INTO `confirmation_sources` VALUES (2, 'EXTERNAL_SEISMIC_SERVICE', 'Servicio sísmico externo', 'External authority or seismic information service.', 1, '2026-06-15 02:38:26.928', NULL);
INSERT INTO `confirmation_sources` VALUES (3, 'SECONDARY_SENSOR_NETWORK', 'Red secundaria de sensores', 'Confirmation from an independent sensor network.', 1, '2026-06-15 02:38:26.928', NULL);

-- ----------------------------
-- Table structure for device_status
-- ----------------------------
CREATE TABLE `device_status`  (
  `device_id` int(10) UNSIGNED NOT NULL COMMENT 'Primary key and foreign key to devices',
  `is_online` tinyint(1) NOT NULL DEFAULT 0 COMMENT 'Current known device connectivity state',
  `last_heartbeat_at` datetime(3) NULL DEFAULT NULL COMMENT 'Most recent valid heartbeat date and time',
  `last_seen_at` datetime(3) NULL DEFAULT NULL COMMENT 'Most recent message received from the device',
  `rssi_dbm` smallint(6) NULL DEFAULT NULL COMMENT 'Last WiFi RSSI value in dBm',
  `latency_ms` int(10) UNSIGNED NULL DEFAULT NULL COMMENT 'Last measured network latency in milliseconds',
  `last_payload` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL DEFAULT NULL COMMENT 'Last MQTT payload received',
  `last_ip_address` varchar(45) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL DEFAULT NULL COMMENT 'Last observed IPv4 or IPv6 address',
  `update` datetime(3) NOT NULL DEFAULT current_timestamp(3) ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`device_id`) USING BTREE,
  INDEX `_device_status_ix_last_heartbeat_at`(`last_heartbeat_at` ASC) USING BTREE,
  INDEX `_device_status_ix_is_online`(`is_online` ASC) USING BTREE,
  CONSTRAINT `_device_status_fk_devices` FOREIGN KEY (`device_id`) REFERENCES `devices` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `_device_status_ck_rssi` CHECK (`rssi_dbm` is null or `rssi_dbm` between -200 and 20)
) ENGINE = InnoDB CHARACTER SET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = 'Current state snapshot for each device' ROW_FORMAT = Dynamic;

-- ----------------------------
-- Records of device_status
-- ----------------------------
INSERT INTO `device_status` VALUES (1, 0, NULL, NULL, NULL, NULL, NULL, NULL, '2026-06-15 02:38:26.945');
INSERT INTO `device_status` VALUES (2, 0, NULL, NULL, NULL, NULL, NULL, NULL, '2026-06-15 02:38:26.945');
INSERT INTO `device_status` VALUES (3, 0, NULL, NULL, NULL, NULL, NULL, NULL, '2026-06-15 02:38:26.945');
INSERT INTO `device_status` VALUES (4, 0, NULL, NULL, NULL, NULL, NULL, NULL, '2026-06-15 02:38:26.945');
INSERT INTO `device_status` VALUES (5, 0, NULL, NULL, NULL, NULL, NULL, NULL, '2026-06-15 02:38:26.945');
INSERT INTO `device_status` VALUES (6, 0, NULL, NULL, NULL, NULL, NULL, NULL, '2026-06-15 02:38:26.945');
INSERT INTO `device_status` VALUES (7, 0, NULL, NULL, NULL, NULL, NULL, NULL, '2026-06-15 02:38:26.945');
INSERT INTO `device_status` VALUES (8, 0, NULL, NULL, NULL, NULL, NULL, NULL, '2026-06-15 02:38:26.945');
INSERT INTO `device_status` VALUES (9, 0, NULL, NULL, NULL, NULL, NULL, NULL, '2026-06-15 02:38:26.945');

-- ----------------------------
-- Table structure for device_status_history
-- ----------------------------
CREATE TABLE `device_status_history`  (
  `id` bigint(20) UNSIGNED NOT NULL AUTO_INCREMENT COMMENT 'Internal device status history ID',
  `device_id` int(10) UNSIGNED NOT NULL COMMENT 'Foreign key to devices',
  `is_online` tinyint(1) NOT NULL COMMENT 'Connectivity state recorded at this moment',
  `heartbeat_at` datetime(3) NULL DEFAULT NULL COMMENT 'Heartbeat date and time associated with the record',
  `rssi_dbm` smallint(6) NULL DEFAULT NULL COMMENT 'WiFi RSSI in dBm',
  `latency_ms` int(10) UNSIGNED NULL DEFAULT NULL COMMENT 'Network latency in milliseconds',
  `payload` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL DEFAULT NULL COMMENT 'MQTT payload associated with the status update',
  `creation` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  PRIMARY KEY (`id`) USING BTREE,
  INDEX `_device_status_history_ix_device_creation`(`device_id` ASC, `creation` ASC) USING BTREE,
  INDEX `_device_status_history_ix_creation`(`creation` ASC) USING BTREE,
  CONSTRAINT `_device_status_history_fk_devices` FOREIGN KEY (`device_id`) REFERENCES `devices` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `_device_status_history_ck_rssi` CHECK (`rssi_dbm` is null or `rssi_dbm` between -200 and 20)
) ENGINE = InnoDB AUTO_INCREMENT = 1 CHARACTER SET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = 'Historical connectivity, heartbeat, RSSI and latency records' ROW_FORMAT = Dynamic;

-- ----------------------------
-- Records of device_status_history
-- ----------------------------

-- ----------------------------
-- Table structure for device_types
-- ----------------------------
CREATE TABLE `device_types`  (
  `id` smallint(5) UNSIGNED NOT NULL AUTO_INCREMENT COMMENT 'Internal device type ID',
  `key` varchar(30) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'Stable application key',
  `name` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'Human-readable device type name',
  `description` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL DEFAULT NULL COMMENT 'Device type description',
  `is_active` tinyint(1) NOT NULL DEFAULT 1 COMMENT 'Whether this device type can be used',
  `creation` datetime(3) NOT NULL DEFAULT current_timestamp(3) COMMENT 'Creation date and time',
  `update` datetime(3) NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP COMMENT 'Last update date and time',
  PRIMARY KEY (`id`) USING BTREE,
  UNIQUE INDEX `_device_types_uk_key`(`key` ASC) USING BTREE,
  UNIQUE INDEX `_device_types_uk_name`(`name` ASC) USING BTREE
) ENGINE = InnoDB AUTO_INCREMENT = 6 CHARACTER SET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = 'Catalog of physical and logical device types' ROW_FORMAT = Dynamic;

-- ----------------------------
-- Records of device_types
-- ----------------------------
INSERT INTO `device_types` VALUES (1, 'MAIN_SENSOR', 'Sensor sísmico principal', 'Primary seismic sensing and event-origin device.', 1, '2026-06-15 02:38:26.920', NULL);
INSERT INTO `device_types` VALUES (2, 'ALARM_NODE', 'Nodo de alarma', 'Distributed node that receives and displays or emits an alert.', 1, '2026-06-15 02:38:26.920', NULL);
INSERT INTO `device_types` VALUES (3, 'GATEWAY', 'Gateway', 'Network or protocol gateway.', 1, '2026-06-15 02:38:26.920', NULL);
INSERT INTO `device_types` VALUES (4, 'SIREN', 'Sirena', 'Audible alert actuator.', 1, '2026-06-15 02:38:26.920', NULL);
INSERT INTO `device_types` VALUES (5, 'DISPLAY', 'Pantalla', 'Visual alert display.', 1, '2026-06-15 02:38:26.920', NULL);

-- ----------------------------
-- Table structure for devices
-- ----------------------------
CREATE TABLE `devices`  (
  `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT COMMENT 'Internal device ID',
  `device_type_id` smallint(5) UNSIGNED NOT NULL COMMENT 'Foreign key to device_types',
  `location_id` int(10) UNSIGNED NULL DEFAULT NULL COMMENT 'Foreign key to locations',
  `code` varchar(20) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'Human-readable device code, e.g. S0 or A1',
  `name` varchar(150) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'Device name',
  `description` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL DEFAULT NULL COMMENT 'Device description',
  `serial_number` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL DEFAULT NULL COMMENT 'Manufacturer serial number',
  `mqtt_topic` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'MQTT topic used by this device',
  `ip_address` varchar(45) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL DEFAULT NULL COMMENT 'Last configured IPv4 or IPv6 address',
  `heartbeat_timeout_ms` int(10) UNSIGNED NOT NULL DEFAULT 2000 COMMENT 'Maximum heartbeat age before considering device offline',
  `is_active` tinyint(1) NOT NULL DEFAULT 1 COMMENT 'Whether this device participates in the system',
  `creation` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  `update` datetime(3) NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`) USING BTREE,
  UNIQUE INDEX `_devices_uk_code`(`code` ASC) USING BTREE,
  UNIQUE INDEX `_devices_uk_mqtt_topic`(`mqtt_topic` ASC) USING BTREE,
  UNIQUE INDEX `_devices_uk_serial_number`(`serial_number` ASC) USING BTREE,
  INDEX `_devices_ix_device_type_id`(`device_type_id` ASC) USING BTREE,
  INDEX `_devices_ix_location_id`(`location_id` ASC) USING BTREE,
  CONSTRAINT `_devices_fk_device_types` FOREIGN KEY (`device_type_id`) REFERENCES `device_types` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `_devices_fk_locations` FOREIGN KEY (`location_id`) REFERENCES `locations` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `_devices_ck_heartbeat_timeout_ms` CHECK (`heartbeat_timeout_ms` between 100 and 86400000)
) ENGINE = InnoDB AUTO_INCREMENT = 10 CHARACTER SET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = 'Physical and logical devices participating in the seismic alert system' ROW_FORMAT = Dynamic;

-- ----------------------------
-- Records of devices
-- ----------------------------
INSERT INTO `devices` VALUES (1, 1, 2, 'S0', 'Sensor sísmico principal S0', NULL, NULL, 'alarma_sismica/S0', NULL, 2000, 1, '2026-06-15 02:38:26.938', NULL);
INSERT INTO `devices` VALUES (2, 2, 3, 'A1', 'Nodo A1 - Centro de Cómputo', NULL, NULL, 'alarma_sismica/A1', NULL, 2000, 1, '2026-06-15 02:38:26.938', NULL);
INSERT INTO `devices` VALUES (3, 2, 4, 'A2', 'Nodo A2 - Dirección', NULL, NULL, 'alarma_sismica/A2', NULL, 2000, 1, '2026-06-15 02:38:26.938', NULL);
INSERT INTO `devices` VALUES (4, 2, 5, 'A3', 'Nodo A3 - Cubículos', NULL, NULL, 'alarma_sismica/A3', NULL, 2000, 1, '2026-06-15 02:38:26.938', NULL);
INSERT INTO `devices` VALUES (5, 2, 6, 'A4', 'Nodo A4 - Laboratorio de Instrumentación', NULL, NULL, 'alarma_sismica/A4', NULL, 2000, 1, '2026-06-15 02:38:26.938', NULL);
INSERT INTO `devices` VALUES (6, 2, 7, 'A5', 'Nodo A5 - Cómputo Alterno', NULL, NULL, 'alarma_sismica/A5', NULL, 2000, 1, '2026-06-15 02:38:26.938', NULL);
INSERT INTO `devices` VALUES (7, 2, 8, 'A6', 'Nodo A6 - Laboratorio de Electrónica', NULL, NULL, 'alarma_sismica/A6', NULL, 2000, 1, '2026-06-15 02:38:26.938', NULL);
INSERT INTO `devices` VALUES (8, 2, 9, 'A7', 'Nodo A7 - FIE Planta Alta', NULL, NULL, 'alarma_sismica/A7', NULL, 2000, 1, '2026-06-15 02:38:26.938', NULL);
INSERT INTO `devices` VALUES (9, 2, 10, 'A8', 'Nodo A8 - FIE Planta Baja', NULL, NULL, 'alarma_sismica/A8', NULL, 2000, 1, '2026-06-15 02:38:26.938', NULL);

-- ----------------------------
-- Table structure for event_confirmations
-- ----------------------------
CREATE TABLE `event_confirmations`  (
  `id` bigint(20) UNSIGNED NOT NULL AUTO_INCREMENT COMMENT 'Internal event confirmation ID',
  `seismic_event_id` bigint(20) UNSIGNED NOT NULL COMMENT 'Foreign key to seismic_events',
  `confirmation_source_id` smallint(5) UNSIGNED NOT NULL COMMENT 'Foreign key to confirmation_sources',
  `is_confirmed` tinyint(1) NOT NULL COMMENT 'Whether the source confirms the event',
  `confirmed_at` datetime(3) NOT NULL COMMENT 'Confirmation date and time',
  `external_reference` varchar(150) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL DEFAULT NULL COMMENT 'Optional source reference or bulletin ID',
  `details` text CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL DEFAULT NULL COMMENT 'Confirmation notes or original response details',
  `creation` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  PRIMARY KEY (`id`) USING BTREE,
  UNIQUE INDEX `_event_confirmations_uk_event_source`(`seismic_event_id` ASC, `confirmation_source_id` ASC) USING BTREE,
  INDEX `_event_confirmations_ix_confirmed_at`(`confirmed_at` ASC) USING BTREE,
  INDEX `_event_confirmations_fk_sources`(`confirmation_source_id` ASC) USING BTREE,
  CONSTRAINT `_event_confirmations_fk_events` FOREIGN KEY (`seismic_event_id`) REFERENCES `seismic_events` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `_event_confirmations_fk_sources` FOREIGN KEY (`confirmation_source_id`) REFERENCES `confirmation_sources` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE = InnoDB AUTO_INCREMENT = 1 CHARACTER SET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = 'Individual external or internal confirmations that support the consolidated event result' ROW_FORMAT = Dynamic;

-- ----------------------------
-- Records of event_confirmations
-- ----------------------------

-- ----------------------------
-- Table structure for event_device_roles
-- ----------------------------
CREATE TABLE `event_device_roles`  (
  `id` smallint(5) UNSIGNED NOT NULL AUTO_INCREMENT COMMENT 'Internal event-device role ID',
  `key` varchar(30) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'Stable application key',
  `name` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'Role name',
  `description` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL DEFAULT NULL COMMENT 'Role description',
  `is_active` tinyint(1) NOT NULL DEFAULT 1,
  `creation` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  `update` datetime(3) NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`) USING BTREE,
  UNIQUE INDEX `_event_device_roles_uk_key`(`key` ASC) USING BTREE,
  UNIQUE INDEX `_event_device_roles_uk_name`(`name` ASC) USING BTREE
) ENGINE = InnoDB AUTO_INCREMENT = 5 CHARACTER SET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = 'Catalog of device participation roles within a seismic event' ROW_FORMAT = Dynamic;

-- ----------------------------
-- Records of event_device_roles
-- ----------------------------
INSERT INTO `event_device_roles` VALUES (1, 'SOURCE', 'Origen', 'Device that originated the event.', 1, '2026-06-15 02:38:26.922', NULL);
INSERT INTO `event_device_roles` VALUES (2, 'CONFIRMING_SENSOR', 'Sensor confirmador', 'Device whose measurements support event confirmation.', 1, '2026-06-15 02:38:26.922', NULL);
INSERT INTO `event_device_roles` VALUES (3, 'ALERT_RECIPIENT', 'Receptor de alerta', 'Device that receives the alert.', 1, '2026-06-15 02:38:26.922', NULL);
INSERT INTO `event_device_roles` VALUES (4, 'ACKNOWLEDGING_DEVICE', 'Dispositivo confirmador', 'Device that acknowledged alert reception.', 1, '2026-06-15 02:38:26.922', NULL);

-- ----------------------------
-- Table structure for event_types
-- ----------------------------
CREATE TABLE `event_types`  (
  `id` smallint(5) UNSIGNED NOT NULL AUTO_INCREMENT COMMENT 'Internal event type ID',
  `key` varchar(30) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'Stable application key',
  `name` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'Human-readable event type name',
  `description` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL DEFAULT NULL COMMENT 'Event type description',
  `is_active` tinyint(1) NOT NULL DEFAULT 1 COMMENT 'Whether this catalog entry can be used',
  `creation` datetime(3) NOT NULL DEFAULT current_timestamp(3) COMMENT 'Creation date and time',
  `update` datetime(3) NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP COMMENT 'Last update date and time',
  PRIMARY KEY (`id`) USING BTREE,
  UNIQUE INDEX `_event_types_uk_key`(`key` ASC) USING BTREE,
  UNIQUE INDEX `_event_types_uk_name`(`name` ASC) USING BTREE
) ENGINE = InnoDB AUTO_INCREMENT = 5 CHARACTER SET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = 'Catalog of seismic event classifications. NO_EVENT is intentionally not stored as a historical event' ROW_FORMAT = Dynamic;

-- ----------------------------
-- Records of event_types
-- ----------------------------
INSERT INTO `event_types` VALUES (1, 'PRE_ALERT', 'Prealerta', 'Possible seismic activity requiring additional validation.', 1, '2026-06-15 02:38:26.916', NULL);
INSERT INTO `event_types` VALUES (2, 'SEISMIC_EVENT', 'Evento sísmico', 'Seismic event detected by one or more sensors.', 1, '2026-06-15 02:38:26.916', NULL);
INSERT INTO `event_types` VALUES (3, 'TEST_EVENT', 'Evento de prueba', 'Controlled test or simulation event.', 1, '2026-06-15 02:38:26.916', NULL);
INSERT INTO `event_types` VALUES (4, 'FALSE_POSITIVE', 'Falso positivo', 'Detection later classified as non-seismic or invalid.', 1, '2026-06-15 02:38:26.916', NULL);

-- ----------------------------
-- Table structure for locations
-- ----------------------------
CREATE TABLE `locations`  (
  `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT COMMENT 'Internal location ID',
  `parent_location_id` int(10) UNSIGNED NULL DEFAULT NULL COMMENT 'Optional parent location for hierarchical organization',
  `code` varchar(30) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'Stable location code',
  `name` varchar(150) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'Location name',
  `description` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL DEFAULT NULL COMMENT 'Location description',
  `latitude` decimal(10, 7) NULL DEFAULT NULL COMMENT 'Optional geographic latitude',
  `longitude` decimal(10, 7) NULL DEFAULT NULL COMMENT 'Optional geographic longitude',
  `map_x_percent` decimal(5, 2) NULL DEFAULT NULL COMMENT 'Horizontal position in the SCADA map from 0 to 100',
  `map_y_percent` decimal(5, 2) NULL DEFAULT NULL COMMENT 'Vertical position in the SCADA map from 0 to 100',
  `is_active` tinyint(1) NOT NULL DEFAULT 1,
  `creation` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  `update` datetime(3) NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`) USING BTREE,
  UNIQUE INDEX `_locations_uk_code`(`code` ASC) USING BTREE,
  INDEX `_locations_ix_parent_location_id`(`parent_location_id` ASC) USING BTREE,
  CONSTRAINT `_locations_fk_parent` FOREIGN KEY (`parent_location_id`) REFERENCES `locations` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `_locations_ck_latitude` CHECK (`latitude` is null or `latitude` >= -90 and `latitude` <= 90),
  CONSTRAINT `_locations_ck_longitude` CHECK (`longitude` is null or `longitude` >= -180 and `longitude` <= 180),
  CONSTRAINT `_locations_ck_map_x` CHECK (`map_x_percent` is null or `map_x_percent` >= 0 and `map_x_percent` <= 100),
  CONSTRAINT `_locations_ck_map_y` CHECK (`map_y_percent` is null or `map_y_percent` >= 0 and `map_y_percent` <= 100)
) ENGINE = InnoDB AUTO_INCREMENT = 11 CHARACTER SET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = 'Hierarchical physical locations and optional map coordinates' ROW_FORMAT = Dynamic;

-- ----------------------------
-- Records of locations
-- ----------------------------
INSERT INTO `locations` VALUES (1, NULL, 'FIE', 'Facultad de Ingeniería Electromecánica', 'Main monitored campus area.', NULL, NULL, NULL, NULL, 1, '2026-06-15 02:38:26.932', NULL);
INSERT INTO `locations` VALUES (2, 1, 'S0', 'Sensor sísmico principal', NULL, NULL, NULL, 78.50, 35.50, 1, '2026-06-15 02:38:26.936', NULL);
INSERT INTO `locations` VALUES (3, 1, 'A1', 'Centro de Cómputo', NULL, NULL, NULL, 64.50, 27.50, 1, '2026-06-15 02:38:26.936', NULL);
INSERT INTO `locations` VALUES (4, 1, 'A2', 'Dirección', NULL, NULL, NULL, 67.50, 27.50, 1, '2026-06-15 02:38:26.936', NULL);
INSERT INTO `locations` VALUES (5, 1, 'A3', 'Cubículos', NULL, NULL, NULL, 70.00, 27.50, 1, '2026-06-15 02:38:26.936', NULL);
INSERT INTO `locations` VALUES (6, 1, 'A4', 'Laboratorio de Instrumentación', NULL, NULL, NULL, 72.50, 40.50, 1, '2026-06-15 02:38:26.936', NULL);
INSERT INTO `locations` VALUES (7, 1, 'A5', 'Cómputo Alterno', NULL, NULL, NULL, 80.00, 40.50, 1, '2026-06-15 02:38:26.936', NULL);
INSERT INTO `locations` VALUES (8, 1, 'A6', 'Laboratorio de Electrónica', NULL, NULL, NULL, 65.00, 40.50, 1, '2026-06-15 02:38:26.936', NULL);
INSERT INTO `locations` VALUES (9, 1, 'A7', 'FIE Planta Alta', NULL, NULL, NULL, 70.50, 54.00, 1, '2026-06-15 02:38:26.936', NULL);
INSERT INTO `locations` VALUES (10, 1, 'A8', 'FIE Planta Baja', NULL, NULL, NULL, 70.50, 60.00, 1, '2026-06-15 02:38:26.936', NULL);

-- ----------------------------
-- Table structure for measurement_batches
-- ----------------------------
CREATE TABLE `measurement_batches`  (
  `id` bigint(20) UNSIGNED NOT NULL AUTO_INCREMENT COMMENT 'Internal measurement batch ID',
  `device_id` int(10) UNSIGNED NOT NULL COMMENT 'Foreign key to devices',
  `measured_at` datetime(3) NOT NULL COMMENT 'Date and time when the measurements were captured',
  `sequence_number` bigint(20) UNSIGNED NULL DEFAULT NULL COMMENT 'Optional source sequence number for ordering/deduplication',
  `raw_payload` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL DEFAULT NULL COMMENT 'Optional original sensor payload for traceability' CHECK (json_valid(`raw_payload`)),
  `creation` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  PRIMARY KEY (`id`) USING BTREE,
  UNIQUE INDEX `_measurement_batches_uk_device_sequence`(`device_id` ASC, `sequence_number` ASC) USING BTREE,
  INDEX `_measurement_batches_ix_device_measured_at`(`device_id` ASC, `measured_at` ASC) USING BTREE,
  INDEX `_measurement_batches_ix_measured_at`(`measured_at` ASC) USING BTREE,
  CONSTRAINT `_measurement_batches_fk_devices` FOREIGN KEY (`device_id`) REFERENCES `devices` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE = InnoDB AUTO_INCREMENT = 1 CHARACTER SET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = 'Timestamped groups of measurements captured by one device' ROW_FORMAT = Dynamic;

-- ----------------------------
-- Records of measurement_batches
-- ----------------------------

-- ----------------------------
-- Table structure for measurement_types
-- ----------------------------
CREATE TABLE `measurement_types`  (
  `id` smallint(5) UNSIGNED NOT NULL AUTO_INCREMENT COMMENT 'Internal measurement type ID',
  `key` varchar(40) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'Stable application key',
  `name` varchar(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'Measurement name',
  `unit_symbol` varchar(20) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL DEFAULT NULL COMMENT 'Unit symbol, e.g. m/s2, Hz, dBm or ms',
  `description` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL DEFAULT NULL COMMENT 'Measurement description',
  `minimum_value` decimal(20, 8) NULL DEFAULT NULL COMMENT 'Optional valid minimum value',
  `maximum_value` decimal(20, 8) NULL DEFAULT NULL COMMENT 'Optional valid maximum value',
  `is_active` tinyint(1) NOT NULL DEFAULT 1 COMMENT 'Whether this measurement can be recorded',
  `creation` datetime(3) NOT NULL DEFAULT current_timestamp(3) COMMENT 'Creation date and time',
  `update` datetime(3) NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP COMMENT 'Last update date and time',
  PRIMARY KEY (`id`) USING BTREE,
  UNIQUE INDEX `_measurement_types_uk_key`(`key` ASC) USING BTREE,
  UNIQUE INDEX `_measurement_types_uk_name_unit`(`name` ASC, `unit_symbol` ASC) USING BTREE,
  CONSTRAINT `_measurement_types_ck_range` CHECK (`minimum_value` is null or `maximum_value` is null or `minimum_value` <= `maximum_value`)
) ENGINE = InnoDB AUTO_INCREMENT = 9 CHARACTER SET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = 'Catalog of measurable physical or network variables' ROW_FORMAT = Dynamic;

-- ----------------------------
-- Records of measurement_types
-- ----------------------------
INSERT INTO `measurement_types` VALUES (1, 'ACCELERATION_X', 'Aceleración eje X', 'm/s²', 'Acceleration measured on the X axis.', NULL, NULL, 1, '2026-06-15 02:38:26.930', NULL);
INSERT INTO `measurement_types` VALUES (2, 'ACCELERATION_Y', 'Aceleración eje Y', 'm/s²', 'Acceleration measured on the Y axis.', NULL, NULL, 1, '2026-06-15 02:38:26.930', NULL);
INSERT INTO `measurement_types` VALUES (3, 'ACCELERATION_Z', 'Aceleración eje Z', 'm/s²', 'Acceleration measured on the Z axis.', NULL, NULL, 1, '2026-06-15 02:38:26.930', NULL);
INSERT INTO `measurement_types` VALUES (4, 'PEAK_ACCELERATION', 'Aceleración pico', 'm/s²', 'Maximum acceleration in the sample window.', NULL, NULL, 1, '2026-06-15 02:38:26.930', NULL);
INSERT INTO `measurement_types` VALUES (5, 'DOMINANT_FREQUENCY', 'Frecuencia dominante', 'Hz', 'Dominant frequency detected in the sample window.', NULL, NULL, 1, '2026-06-15 02:38:26.930', NULL);
INSERT INTO `measurement_types` VALUES (6, 'MAGNITUDE_ESTIMATE', 'Magnitud estimada', NULL, 'Locally estimated event magnitude.', NULL, NULL, 1, '2026-06-15 02:38:26.930', NULL);
INSERT INTO `measurement_types` VALUES (7, 'RSSI', 'Intensidad de señal WiFi', 'dBm', 'Received signal strength indicator.', NULL, NULL, 1, '2026-06-15 02:38:26.930', NULL);
INSERT INTO `measurement_types` VALUES (8, 'LATENCY', 'Latencia de red', 'ms', 'Network round-trip or application latency.', NULL, NULL, 1, '2026-06-15 02:38:26.930', NULL);

-- ----------------------------
-- Table structure for measurement_values
-- ----------------------------
CREATE TABLE `measurement_values`  (
  `measurement_batch_id` bigint(20) UNSIGNED NOT NULL COMMENT 'Foreign key to measurement_batches',
  `measurement_type_id` smallint(5) UNSIGNED NOT NULL COMMENT 'Foreign key to measurement_types',
  `value` decimal(20, 8) NOT NULL COMMENT 'Measured numeric value',
  `quality_percent` decimal(5, 2) NULL DEFAULT NULL COMMENT 'Optional measurement quality from 0 to 100',
  PRIMARY KEY (`measurement_batch_id`, `measurement_type_id`) USING BTREE,
  INDEX `_measurement_values_ix_measurement_type_id`(`measurement_type_id` ASC) USING BTREE,
  CONSTRAINT `_measurement_values_fk_batches` FOREIGN KEY (`measurement_batch_id`) REFERENCES `measurement_batches` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `_measurement_values_fk_types` FOREIGN KEY (`measurement_type_id`) REFERENCES `measurement_types` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `_measurement_values_ck_quality` CHECK (`quality_percent` is null or `quality_percent` >= 0 and `quality_percent` <= 100)
) ENGINE = InnoDB CHARACTER SET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = 'Normalized numeric values belonging to a measurement batch' ROW_FORMAT = Dynamic;

-- ----------------------------
-- Records of measurement_values
-- ----------------------------

-- ----------------------------
-- Table structure for seismic_event_devices
-- ----------------------------
CREATE TABLE `seismic_event_devices`  (
  `seismic_event_id` bigint(20) UNSIGNED NOT NULL COMMENT 'Foreign key to seismic_events',
  `device_id` int(10) UNSIGNED NOT NULL COMMENT 'Foreign key to devices',
  `event_device_role_id` smallint(5) UNSIGNED NOT NULL COMMENT 'Foreign key to event_device_roles',
  `received_at` datetime(3) NULL DEFAULT NULL COMMENT 'Date and time this device contributed to or received the event',
  `confidence_percent` decimal(5, 2) NULL DEFAULT NULL COMMENT 'Device-specific confidence from 0 to 100',
  `details` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL DEFAULT NULL COMMENT 'Optional participation details',
  `creation` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  PRIMARY KEY (`seismic_event_id`, `device_id`, `event_device_role_id`) USING BTREE,
  INDEX `_seismic_event_devices_ix_device_id`(`device_id` ASC) USING BTREE,
  INDEX `_seismic_event_devices_ix_role_id`(`event_device_role_id` ASC) USING BTREE,
  CONSTRAINT `_seismic_event_devices_fk_devices` FOREIGN KEY (`device_id`) REFERENCES `devices` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `_seismic_event_devices_fk_events` FOREIGN KEY (`seismic_event_id`) REFERENCES `seismic_events` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `_seismic_event_devices_fk_roles` FOREIGN KEY (`event_device_role_id`) REFERENCES `event_device_roles` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `_seismic_event_devices_ck_confidence` CHECK (`confidence_percent` is null or `confidence_percent` >= 0 and `confidence_percent` <= 100)
) ENGINE = InnoDB CHARACTER SET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = 'Many-to-many relationship between events and participating devices' ROW_FORMAT = Dynamic;

-- ----------------------------
-- Records of seismic_event_devices
-- ----------------------------

-- ----------------------------
-- Table structure for seismic_events
-- ----------------------------
CREATE TABLE `seismic_events`  (
  `id` bigint(20) UNSIGNED NOT NULL AUTO_INCREMENT COMMENT 'Internal seismic event ID',
  `source_device_id` int(10) UNSIGNED NOT NULL COMMENT 'Primary device that originated the event',
  `event_type_id` smallint(5) UNSIGNED NOT NULL COMMENT 'Foreign key to event_types',
  `alert_level_id` smallint(5) UNSIGNED NOT NULL COMMENT 'Foreign key to alert_levels',
  `detected_at` datetime(3) NOT NULL COMMENT 'Date and time when the event was detected',
  `ended_at` datetime(3) NULL DEFAULT NULL COMMENT 'Optional date and time when the event ended',
  `external_confirmation` tinyint(1) NULL DEFAULT NULL COMMENT 'NULL=pending/unknown, 0=rejected/not confirmed, 1=confirmed',
  `external_reference` varchar(150) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL DEFAULT NULL COMMENT 'Optional external reference or bulletin identifier',
  `confidence_percent` decimal(5, 2) NULL DEFAULT NULL COMMENT 'Calculated event confidence from 0 to 100',
  `description` text CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL DEFAULT NULL COMMENT 'Event details or observations',
  `creation` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  `update` datetime(3) NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`) USING BTREE,
  INDEX `_seismic_events_ix_detected_at`(`detected_at` ASC) USING BTREE,
  INDEX `_seismic_events_ix_source_detected_at`(`source_device_id` ASC, `detected_at` ASC) USING BTREE,
  INDEX `_seismic_events_ix_event_type_id`(`event_type_id` ASC) USING BTREE,
  INDEX `_seismic_events_ix_alert_level_id`(`alert_level_id` ASC) USING BTREE,
  CONSTRAINT `_seismic_events_fk_alert_levels` FOREIGN KEY (`alert_level_id`) REFERENCES `alert_levels` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `_seismic_events_fk_event_types` FOREIGN KEY (`event_type_id`) REFERENCES `event_types` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `_seismic_events_fk_source_device` FOREIGN KEY (`source_device_id`) REFERENCES `devices` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `_seismic_events_ck_dates` CHECK (`ended_at` is null or `ended_at` >= `detected_at`),
  CONSTRAINT `_seismic_events_ck_confidence` CHECK (`confidence_percent` is null or `confidence_percent` >= 0 and `confidence_percent` <= 100)
) ENGINE = InnoDB AUTO_INCREMENT = 1 CHARACTER SET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = 'Historical seismic events. Absence of rows is represented by the UI as NO EVENT' ROW_FORMAT = Dynamic;

-- ----------------------------
-- Records of seismic_events
-- ----------------------------

-- ----------------------------
-- Table structure for drills
-- ----------------------------
CREATE TABLE `drills`  (
  `id` bigint(20) UNSIGNED NOT NULL AUTO_INCREMENT COMMENT 'Internal simulation drill ID',
  `administrator_id` int(10) UNSIGNED NOT NULL COMMENT 'Administrator who registered or coordinated the drill',
  `seismic_event_id` bigint(20) UNSIGNED NULL DEFAULT NULL COMMENT 'Optional TEST_EVENT associated with the drill',
  `name` varchar(150) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'Drill name or identifier',
  `scheduled_at` datetime(3) NULL DEFAULT NULL COMMENT 'Planned date and time',
  `started_at` datetime(3) NOT NULL DEFAULT current_timestamp(3) COMMENT 'Actual drill start date and time',
  `ended_at` datetime(3) NULL DEFAULT NULL COMMENT 'Actual drill end date and time',
  `status` varchar(20) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'IN_PROGRESS' COMMENT 'PLANNED, IN_PROGRESS, COMPLETED or CANCELLED',
  `result` varchar(20) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PENDING' COMMENT 'PENDING, SUCCESS, PARTIAL or FAILED',
  `participants_count` int(10) UNSIGNED NULL DEFAULT NULL COMMENT 'Optional number of participants',
  `description` text CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL DEFAULT NULL COMMENT 'Purpose, scope or drill description',
  `observations` text CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL DEFAULT NULL COMMENT 'Outcome notes and observations',
  `creation` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  `update` datetime(3) NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`) USING BTREE,
  UNIQUE INDEX `_drills_uk_seismic_event_id`(`seismic_event_id` ASC) USING BTREE,
  INDEX `_drills_ix_administrator_id`(`administrator_id` ASC) USING BTREE,
  INDEX `_drills_ix_started_at`(`started_at` ASC) USING BTREE,
  INDEX `_drills_ix_status`(`status` ASC) USING BTREE,
  CONSTRAINT `_drills_fk_administrators` FOREIGN KEY (`administrator_id`) REFERENCES `administrators` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `_drills_fk_seismic_events` FOREIGN KEY (`seismic_event_id`) REFERENCES `seismic_events` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `_drills_ck_dates` CHECK (`ended_at` is null or `ended_at` >= `started_at`),
  CONSTRAINT `_drills_ck_status` CHECK (`status` in ('PLANNED','IN_PROGRESS','COMPLETED','CANCELLED')),
  CONSTRAINT `_drills_ck_result` CHECK (`result` in ('PENDING','SUCCESS','PARTIAL','FAILED'))
) ENGINE = InnoDB AUTO_INCREMENT = 1 CHARACTER SET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = 'Registered SAS-FIE seismic simulation drills and their outcomes' ROW_FORMAT = Dynamic;

-- ----------------------------
-- Records of drills
-- ----------------------------

-- ----------------------------
-- View structure for v_device_dashboard
-- ----------------------------
CREATE ALGORITHM = UNDEFINED SQL SECURITY DEFINER VIEW `v_device_dashboard` AS SELECT
    d.`id` AS `device_id`,
    d.`code` AS `device_code`,
    d.`name` AS `device_name`,
    dt.`key` AS `device_type_key`,
    dt.`name` AS `device_type_name`,
    l.`code` AS `location_code`,
    l.`name` AS `location_name`,
    l.`map_x_percent`,
    l.`map_y_percent`,
    d.`mqtt_topic`,
    d.`heartbeat_timeout_ms`,
    COALESCE(ds.`is_online`, FALSE) AS `is_online`,
    ds.`last_heartbeat_at`,
    CASE
        WHEN ds.`last_heartbeat_at` IS NULL THEN NULL
        ELSE TIMESTAMPDIFF(MICROSECOND, ds.`last_heartbeat_at`, CURRENT_TIMESTAMP(3)) DIV 1000
    END AS `heartbeat_age_ms`,
    ds.`rssi_dbm`,
    ds.`latency_ms`,
    ds.`last_payload`,
    ds.`update` AS `status_update`
FROM `devices` d
INNER JOIN `device_types` dt ON dt.`id` = d.`device_type_id`
LEFT JOIN `locations` l ON l.`id` = d.`location_id`
LEFT JOIN `device_status` ds ON ds.`device_id` = d.`id`
WHERE d.`is_active` = TRUE ;

-- ----------------------------
-- View structure for v_latest_seismic_event
-- ----------------------------
CREATE ALGORITHM = UNDEFINED SQL SECURITY DEFINER VIEW `v_latest_seismic_event` AS SELECT
    se.`id` AS `seismic_event_id`,
    se.`detected_at`,
    se.`ended_at`,
    et.`key` AS `event_type_key`,
    et.`name` AS `event_type_name`,
    al.`key` AS `alert_level_key`,
    al.`name` AS `alert_level_name`,
    al.`severity_rank`,
    al.`font_color`,
    al.`background_color`,
    d.`code` AS `source_device_code`,
    d.`name` AS `source_device_name`,
    se.`external_confirmation`,
    se.`external_reference`,
    se.`confidence_percent`,
    se.`description`
FROM `seismic_events` se
INNER JOIN `event_types` et ON et.`id` = se.`event_type_id`
INNER JOIN `alert_levels` al ON al.`id` = se.`alert_level_id`
INNER JOIN `devices` d ON d.`id` = se.`source_device_id`
WHERE se.`id` = (
    SELECT se2.`id`
    FROM `seismic_events` se2
    ORDER BY se2.`detected_at` DESC, se2.`id` DESC
    LIMIT 1
) ;

SET FOREIGN_KEY_CHECKS = 1;

-- Apply ONCE to the existing sas_fie database from the supplied dump.
-- Preserves administrators, devices, existing drills and all other records.
-- Schema identifiers are English; display names and hardware MQTT topics are preserved.
USE sas_fie;
ALTER TABLE drills
  DROP FOREIGN KEY _drills_fk_administrators,
  DROP FOREIGN KEY _drills_fk_seismic_events,
  DROP CONSTRAINT _drills_ck_dates,
  DROP CONSTRAINT _drills_ck_status,
  DROP CONSTRAINT _drills_ck_result,
  MODIFY started_at datetime(3) NULL DEFAULT NULL COMMENT 'Actual start time; NULL until execution starts',
  MODIFY status varchar(20) NOT NULL DEFAULT 'PLANNED' COMMENT 'PLANNED, STARTING, IN_PROGRESS, STOPPING, COMPLETED, CANCELLED or FAILED',
  ADD duration_seconds smallint UNSIGNED NOT NULL DEFAULT 8,
  ADD stops_at datetime(3) NULL,
  ADD stop_requested_at datetime(3) NULL,
  ADD CONSTRAINT _drills_fk_administrators FOREIGN KEY (administrator_id) REFERENCES administrators(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT _drills_fk_seismic_events FOREIGN KEY (seismic_event_id) REFERENCES seismic_events(id) ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT _drills_ck_dates CHECK (ended_at IS NULL OR (started_at IS NOT NULL AND ended_at >= started_at)),
  ADD CONSTRAINT _drills_ck_status CHECK (status IN ('PLANNED','STARTING','IN_PROGRESS','STOPPING','COMPLETED','CANCELLED','FAILED')),
  ADD CONSTRAINT _drills_ck_result CHECK (result IN ('PENDING','SUCCESS','PARTIAL','FAILED')),
  ADD CONSTRAINT _drills_ck_duration CHECK (duration_seconds BETWEEN 3 AND 120);
UPDATE drills SET started_at = NULL WHERE status = 'PLANNED' AND ended_at IS NULL;

CREATE TABLE drill_devices (
  drill_id bigint UNSIGNED NOT NULL,
  device_id int UNSIGNED NOT NULL,
  command_topic varchar(255) NOT NULL COMMENT 'Snapshot of the hardware command topic',
  start_status varchar(12) NOT NULL DEFAULT 'PENDING',
  stop_status varchar(12) NOT NULL DEFAULT 'PENDING',
  start_sent_at datetime(3) NULL,
  stop_sent_at datetime(3) NULL,
  stop_attempts int UNSIGNED NOT NULL DEFAULT 0,
  last_error varchar(500) NULL,
  PRIMARY KEY (drill_id, device_id),
  CONSTRAINT _drill_devices_fk_drills FOREIGN KEY (drill_id) REFERENCES drills(id) ON DELETE CASCADE,
  CONSTRAINT _drill_devices_fk_devices FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE RESTRICT,
  CONSTRAINT _drill_devices_ck_start CHECK (start_status IN ('PENDING','SENDING','SENT','FAILED')),
  CONSTRAINT _drill_devices_ck_stop CHECK (stop_status IN ('PENDING','SENT','FAILED'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE drill_runtime (
  id tinyint UNSIGNED NOT NULL PRIMARY KEY,
  active_drill_id bigint UNSIGNED NULL,
  worker_seen_at datetime(3) NULL,
  CONSTRAINT _drill_runtime_fk_drills FOREIGN KEY (active_drill_id) REFERENCES drills(id) ON DELETE RESTRICT,
  CONSTRAINT _drill_runtime_ck_singleton CHECK (id = 1)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
INSERT INTO drill_runtime (id) VALUES (1);
