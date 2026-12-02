-- ADDITIVE, SYNTHETIC STAGING ONLY; not a production migration.
-- Before import, operator must verify p3_synthetic.p3_fixture_marker contains
-- id=1 / purpose=P3_SYNTHETIC_ONLY_NOT_CUSTOMER_DATA and both tables are absent.
-- Fully qualified names avoid dependence on a caller's default database.
-- No IF NOT EXISTS: an existing table must be reviewed, not silently accepted.
-- These tables stay EMPTY. Never copy or synthesize real financial history here.

-- Legacy bank wallet deposits, NOT tbl_invoices (paid VPS service invoices).
CREATE TABLE `p3_synthetic`.`invoices` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `amount` BIGINT NOT NULL DEFAULT 0,
    `create_time` BIGINT UNSIGNED NOT NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Legacy prepaid-card wallet deposits. Only completed rows feed the header.
CREATE TABLE `p3_synthetic`.`cards` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `price` BIGINT NOT NULL DEFAULT 0,
    `status` VARCHAR(32) NOT NULL,
    `update_date` DATETIME NOT NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
