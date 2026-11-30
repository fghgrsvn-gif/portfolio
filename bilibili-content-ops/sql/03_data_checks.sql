USE bilibili_content_ops;

-- 本批预期 48 条视频、96 条快照、48 条评分记录，异常项均为 0。
-- 主键和外键在导入时拦截重复快照及缺失视频键。
SELECT
    COUNT(*) AS video_count,
    (SELECT COUNT(*) FROM video_snapshots) AS snapshot_count,
    (SELECT COUNT(*) FROM video_scores) AS score_row_count,
    COUNT(CASE WHEN first_collected_at IS NULL OR last_collected_at IS NULL THEN 1 END)
        AS unpaired_videos,
    COUNT(CASE WHEN interval_seconds <= 0 THEN 1 END) AS invalid_intervals,
    COUNT(CASE WHEN view_increment < 0 THEN 1 END) AS negative_increments,
    COUNT(CASE WHEN first_collected_at < published_at THEN 1 END)
        AS first_snapshot_before_publish,
    COUNT(CASE WHEN s.bvid IS NULL THEN 1 END) AS missing_score_rows
FROM video_snapshot_pairs AS p
LEFT JOIN video_scores AS s ON s.bvid = p.bvid;

-- 缺分按 NULL 计数，待核维度同时包含已有分数但适用范围有限的记录。
SELECT
    v.category,
    COUNT(*) AS video_count,
    COUNT(CASE WHEN s.concept_review_note IS NOT NULL
              OR s.chain_review_note IS NOT NULL
              OR s.source_review_note IS NOT NULL
              OR s.transfer_review_note IS NOT NULL THEN 1 END) AS review_candidates,
    COUNT(*) - COUNT(s.concept_score) AS unknown_concept_scores,
    COUNT(*) - COUNT(s.chain_score) AS unknown_chain_scores,
    COUNT(*) - COUNT(s.source_score) AS unknown_source_scores,
    COUNT(*) - COUNT(s.transfer_score) AS unknown_transfer_scores,
    COUNT(CASE WHEN s.chain_score IS NOT NULL AND s.chain_review_note IS NOT NULL THEN 1 END)
        AS chain_scores_needing_scope_review
FROM videos AS v
LEFT JOIN video_scores AS s ON s.bvid = v.bvid
GROUP BY v.category
ORDER BY v.category;
