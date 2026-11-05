-- Apply ONCE to the existing sas_fie database from the supplied dump.
-- Preserves administrators, devices, existing drills and all other records.
-- Schema identifiers are English; display names and hardware MQTT topics are preserved.
USE sas_fie;
RENAME TABLE simulacros TO drills;
ALTER TABLE drills
  DROP FOREIGN KEY _simulacros_fk_administrators,
  DROP FOREIGN KEY _simulacros_fk_seismic_events,
  DROP CONSTRAINT _simulacros_ck_dates,
  DROP CONSTRAINT _simulacros_ck_status,
  DROP CONSTRAINT _simulacros_ck_result,
  RENAME INDEX _simulacros_uk_seismic_event_id TO _drills_uk_seismic_event_id,
  RENAME INDEX _simulacros_ix_administrator_id TO _drills_ix_administrator_id,
  RENAME INDEX _simulacros_ix_started_at TO _drills_ix_started_at,
  RENAME INDEX _simulacros_ix_status TO _drills_ix_status,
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
