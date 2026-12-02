-- Fresh isolated database ONLY. No production migration or historical data.
-- The runtime generator prepends CREATE DATABASE/USE; reruns fail, never overwrite.
CREATE TABLE p3_fixture_marker (
    id INT PRIMARY KEY, purpose VARCHAR(64) NOT NULL
) ENGINE=InnoDB;
INSERT INTO p3_fixture_marker VALUES (1,'P3_SYNTHETIC_ONLY_NOT_CUSTOMER_DATA');

CREATE TABLE options (
    id INT AUTO_INCREMENT PRIMARY KEY,
    `key` VARCHAR(120) NOT NULL UNIQUE, value TEXT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE users (
    id INT PRIMARY KEY, username VARCHAR(64) NOT NULL UNIQUE,
    password VARCHAR(255) NOT NULL, name VARCHAR(80) NOT NULL,
    email VARCHAR(255) NULL, avatar VARCHAR(255) NULL,
    phone VARCHAR(20) NULL, cccd VARCHAR(20) NULL, address VARCHAR(255) NULL,
    permanent_address VARCHAR(255) NULL, profile_visibility VARCHAR(16) NOT NULL DEFAULT 'private',
    level VARCHAR(24) NOT NULL, banned TINYINT NOT NULL DEFAULT 0,
    noti_extend TINYINT NOT NULL DEFAULT 0, last_activity_at DATETIME NULL,
    create_date DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_users_last_activity(last_activity_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE auth_sessions (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, user_id INT NOT NULL,
    session_digest CHAR(64) NOT NULL, source VARCHAR(24) NOT NULL,
    ip VARCHAR(45) NOT NULL DEFAULT '', user_agent VARCHAR(255) NOT NULL DEFAULT '',
    device_name VARCHAR(255) NOT NULL DEFAULT '', remember_selector VARCHAR(32) NULL,
    created_at DATETIME NOT NULL, last_activity_at DATETIME NOT NULL,
    idle_expires_at DATETIME NOT NULL, expires_at DATETIME NOT NULL, revoked_at DATETIME NULL,
    INDEX user_sessions(user_id), FOREIGN KEY(user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE vynx_ai_conversations (
    id CHAR(32) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
    owner_id INT NOT NULL, title VARCHAR(120) NOT NULL,
    archived TINYINT NOT NULL DEFAULT 0, created_at DATETIME NOT NULL,
    updated_at DATETIME NOT NULL, INDEX owner_updated(owner_id,archived,updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE vynx_ai_messages (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    conversation_id CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    speaker VARCHAR(12) NOT NULL, content MEDIUMTEXT NOT NULL,
    status VARCHAR(12) NOT NULL, created_at DATETIME NOT NULL,
    INDEX conversation_messages(conversation_id,id),
    FOREIGN KEY(conversation_id) REFERENCES vynx_ai_conversations(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE tbl_invoices (
    id INT PRIMARY KEY, user_id INT NOT NULL,
    status VARCHAR(16) NOT NULL, amount BIGINT NOT NULL, created_at DATETIME NOT NULL
) ENGINE=InnoDB;
CREATE TABLE vps_checkout (
    invoice_id INT NOT NULL UNIQUE, user_id INT NOT NULL,
    amount BIGINT NOT NULL, status VARCHAR(16) NOT NULL,
    operation VARCHAR(16) NOT NULL, request_json TEXT NOT NULL, updated_at DATETIME NOT NULL
) ENGINE=InnoDB;

-- Fixed report month: 2026-11, Asia/Ho_Chi_Minh. All records are synthetic.
-- Expected live: buy 150000 + renew 50000 + upgrade 25000 = 225000, 3 transactions.
-- Separate demo: 75000/1; unverified: 80000/1; complete=false.
-- Outside-window transactions must not be included.
INSERT INTO tbl_invoices VALUES
 (1,101,'paid',150000,'2026-11-01 00:00:00'),
 (2,101,'paid',50000,'2026-11-15 12:00:00'),
 (3,102,'paid',25000,'2026-11-30 23:59:59'),
 (4,102,'paid',75000,'2026-11-10 00:00:00'),
 (5,101,'paid',80000,'2026-11-10 00:00:00'),
 (6,101,'paid',90000,'2026-12-01 00:00:00'),
 (7,101,'paid',99000,'2026-10-31 23:59:59');
INSERT INTO vps_checkout VALUES
 (1,101,150000,'paid','buy','{"provider":"live"}','2026-11-01 00:00:00'),
 (2,101,50000,'paid','renew','{"provider":"live"}','2026-11-15 12:00:00'),
 (3,102,25000,'paid','upgrade','{"provider":"live"}','2026-11-30 23:59:59'),
 (4,102,75000,'paid','buy','{"provider":"demo"}','2026-11-10 00:00:00'),
 (6,101,90000,'paid','buy','{"provider":"live"}','2026-12-01 00:00:00'),
 (7,101,99000,'paid','buy','{"provider":"live"}','2026-10-31 23:59:59');

INSERT INTO options (`key`,value) VALUES
 ('title','Vynx P3 Synthetic Staging'),('description','Isolated acceptance fixtures'),
 ('timezone','Asia/Ho_Chi_Minh'),('custom_cursor_status','0'),('ui_sounds_status','0'),
 ('logo','/assets/images/avt.png'),('favicon','/assets/images/avt.png'),
 ('meow_ai_enabled','1'),('meow_ai_timeout','45'),('meow_ai_max_message','2000'),
 ('meow_ai_fast','0'),('meow_support_ai_enabled','0'),
 ('commerce_phase1_enabled','0'),('vps_external_enabled','0'),
 ('vps_provider_mode','demo'),('hosting_provider_mode','demo'),('sales_mode','demo'),
 ('smtp_status','0'),('status_sepay','0');

-- Intentionally no support visits, tickets, memory jobs or finance/payment workers.
-- An unavailable status for those out-of-scope features is not a P3 failure.
