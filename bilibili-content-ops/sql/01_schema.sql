CREATE DATABASE IF NOT EXISTS bilibili_content_ops
    CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
USE bilibili_content_ops;

CREATE TABLE IF NOT EXISTS videos (
    bvid CHAR(12) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
    sample_no SMALLINT UNSIGNED NOT NULL UNIQUE,
    title VARCHAR(255) NOT NULL,
    category VARCHAR(40) NOT NULL,
    published_at DATETIME NOT NULL
) ENGINE = InnoDB;

CREATE TABLE IF NOT EXISTS video_snapshots (
    bvid CHAR(12) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    wave TINYINT UNSIGNED NOT NULL CHECK (wave IN (1, 2)),
    collected_at DATETIME NOT NULL,
    views BIGINT NOT NULL CHECK (views >= 0),
    PRIMARY KEY (bvid, wave),
    FOREIGN KEY (bvid) REFERENCES videos (bvid)
) ENGINE = InnoDB;

CREATE TABLE IF NOT EXISTS video_scores (
    bvid CHAR(12) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
    concept_score TINYINT UNSIGNED CHECK (concept_score BETWEEN 0 AND 3),
    chain_score TINYINT UNSIGNED CHECK (chain_score BETWEEN 0 AND 3),
    source_score TINYINT UNSIGNED CHECK (source_score BETWEEN 0 AND 3),
    transfer_score TINYINT UNSIGNED CHECK (transfer_score BETWEEN 0 AND 3),
    concept_review_note VARCHAR(160),
    chain_review_note VARCHAR(160),
    source_review_note VARCHAR(160),
    transfer_review_note VARCHAR(160),
    FOREIGN KEY (bvid) REFERENCES videos (bvid),
    CHECK (concept_score IS NOT NULL OR concept_review_note IS NOT NULL),
    CHECK (chain_score IS NOT NULL OR chain_review_note IS NOT NULL),
    CHECK (source_score IS NOT NULL OR source_review_note IS NOT NULL),
    CHECK (transfer_score IS NOT NULL OR transfer_review_note IS NOT NULL)
) ENGINE = InnoDB;

CREATE OR REPLACE VIEW video_snapshot_pairs AS
SELECT
    v.bvid,
    v.sample_no,
    v.title,
    v.category,
    v.published_at,
    first_wave.collected_at AS first_collected_at,
    last_wave.collected_at AS last_collected_at,
    first_wave.views AS first_views,
    last_wave.views AS last_views,
    last_wave.views - first_wave.views AS view_increment,
    TIMESTAMPDIFF(SECOND, first_wave.collected_at, last_wave.collected_at) AS interval_seconds
FROM videos AS v
LEFT JOIN video_snapshots AS first_wave
    ON first_wave.bvid = v.bvid AND first_wave.wave = 1
LEFT JOIN video_snapshots AS last_wave
    ON last_wave.bvid = v.bvid AND last_wave.wave = 2;
