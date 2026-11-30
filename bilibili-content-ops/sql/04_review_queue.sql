USE bilibili_content_ops;

WITH daily_growth AS (
    SELECT
        p.*,
        CAST(view_increment AS DECIMAL(30, 12)) * 86400 / interval_seconds
            AS daily_new_views
    FROM video_snapshot_pairs AS p
    WHERE interval_seconds > 0
      AND view_increment >= 0
      AND first_collected_at >= published_at
),
category_ranks AS (
    SELECT
        g.*,
        ROW_NUMBER() OVER (
            PARTITION BY category ORDER BY daily_new_views DESC, bvid
        ) AS category_rank,
        COUNT(*) OVER (PARTITION BY category) AS category_size
    FROM daily_growth AS g
),
candidates AS (
    SELECT
        r.*,
        category_rank <= CEIL(category_size * 0.30) AS is_priority,
        CAST(category_rank AS DECIMAL(20, 10)) / category_size AS rank_fraction,
        (concept_review_note IS NOT NULL) + (chain_review_note IS NOT NULL)
            + (source_review_note IS NOT NULL) + (transfer_review_note IS NOT NULL)
            AS pending_dimensions,
        CONCAT_WS('、',
            IF(concept_review_note IS NOT NULL, '概念解释', NULL),
            IF(chain_review_note IS NOT NULL, '论证链', NULL),
            IF(source_review_note IS NOT NULL, '出处定位', NULL),
            IF(transfer_review_note IS NOT NULL, '知识迁移', NULL)
        ) AS dimensions_to_review,
        CONCAT_WS('；',
            CONCAT('概念解释：', concept_review_note),
            CONCAT('论证链：', chain_review_note),
            CONCAT('出处定位：', source_review_note),
            CONCAT('知识迁移：', transfer_review_note)
        ) AS review_notes
    FROM category_ranks AS r
    JOIN video_scores AS s ON s.bvid = r.bvid
    WHERE concept_review_note IS NOT NULL
       OR chain_review_note IS NOT NULL
       OR source_review_note IS NOT NULL
       OR transfer_review_note IS NOT NULL
),
ordered_queue AS (
    SELECT
        c.*,
        ROW_NUMBER() OVER (
            ORDER BY is_priority DESC, rank_fraction, pending_dimensions DESC,
                     daily_new_views DESC, sample_no
        ) AS queue_position
    FROM candidates AS c
)
SELECT
    queue_position AS `复核顺序`,
    IF(is_priority, '优先', '候补') AS `入选档位`,
    sample_no AS `样本编号`,
    bvid AS `BV号`,
    title AS `视频标题`,
    category AS `内容类别`,
    first_collected_at AS `首次采集时间`,
    last_collected_at AS `二次采集时间`,
    first_views AS `首次累计播放`,
    last_views AS `二次累计播放`,
    view_increment AS `新增播放`,
    ROUND(interval_seconds / 86400.00000000, 4) AS `间隔天数`,
    ROUND(daily_new_views, 2) AS `日均新增播放`,
    category_rank AS `组内名次`,
    category_size AS `组内样本数`,
    dimensions_to_review AS `待核维度`,
    IF(is_priority,
       CONCAT('组内第 ', category_rank, ' 名，达到本组前 ', CEIL(category_size * 0.30),
              ' 名阈值，存在待核维度'),
       CONCAT('按组内相对名次补位，组内第 ', category_rank, '/', category_size,
              ' 名，存在待核维度')
    ) AS `入选原因`,
    review_notes AS `复核动作`
FROM ordered_queue
WHERE queue_position <= 10
ORDER BY queue_position;
