import { readFile } from 'node:fs/promises';
import { sourceSql } from './mysql.mjs';
import { readRoute, validateRoute } from './routes.mjs';

const scope = '2026 年 10 月 48 条历史样本的去标识复跑数据，采集间隔与播放增量沿用原值';

function sqlText(value) {
  return "CONVERT(X'" + Buffer.from(value, 'utf8').toString('hex') + "' USING utf8mb4)";
}

function bind(statement, values) {
  const bindings = values.map((value, index) => {
    const variable = '@p' + (index + 1);
    const literal = value === null ? 'NULL' : typeof value === 'number' ? String(value) : sqlText(value);
    return { variable, literal };
  });
  return [
    'SET @ops_statement = ' + sqlText(statement) + ';',
    ...bindings.map(({ variable, literal }) => `SET ${variable} = ${literal};`),
    'PREPARE ops_query FROM @ops_statement;',
    'EXECUTE ops_query USING ' + bindings.map(({ variable }) => variable).join(', ') + ';',
    'DEALLOCATE PREPARE ops_query;',
  ].join('\n');
}

// The existing report is the authority for ranking and the global review quota.
async function queueSelect() {
  const report = await readFile(new URL('04_review_queue.sql', sourceSql), 'utf8');
  const statement = report.trim().replace(/^USE bilibili_content_ops;\s*/i, '').replace(/;$/, '');
  if (!/^WITH\s/i.test(statement)) throw new Error('无法识别作品二的复核名单 SQL');
  return statement;
}

const queueFields = `JSON_OBJECT(
  'position', q.\`复核顺序\`, 'tier', q.\`入选档位\`, 'sampleNo', q.\`样本编号\`,
  'bvid', q.\`BV号\`, 'title', q.\`视频标题\`, 'category', q.\`内容类别\`,
  'dailyNewViews', q.\`日均新增播放\`, 'categoryRank', q.\`组内名次\`,
  'categorySize', q.\`组内样本数\`, 'pendingDimensions', q.\`待核维度\`,
  'reason', q.\`入选原因\`, 'actions', q.\`复核动作\`
)`;

const coverageSql = `
WITH coverage AS (
  SELECT v.category, COUNT(*) AS videos, COUNT(*) * 4 AS expected_scores,
    COUNT(*) * 4 - COUNT(s.concept_score) - COUNT(s.chain_score)
      - COUNT(s.source_score) - COUNT(s.transfer_score) AS missing_scores,
    COUNT(CASE WHEN s.concept_score IS NOT NULL AND s.concept_review_note IS NOT NULL THEN 1 END)
      + COUNT(CASE WHEN s.chain_score IS NOT NULL AND s.chain_review_note IS NOT NULL THEN 1 END)
      + COUNT(CASE WHEN s.source_score IS NOT NULL AND s.source_review_note IS NOT NULL THEN 1 END)
      + COUNT(CASE WHEN s.transfer_score IS NOT NULL AND s.transfer_review_note IS NOT NULL THEN 1 END)
        AS scored_needing_review
  FROM videos AS v LEFT JOIN video_scores AS s ON s.bvid = v.bvid
  GROUP BY v.category
)
SELECT JSON_OBJECT(
  'category', category, 'videos', videos, 'expected', expected_scores,
  'missing', missing_scores, 'scoredNeedingReview', scored_needing_review,
  'missingPercent', ROUND(100.0 * missing_scores / expected_scores, 2),
  'coveragePercent', ROUND(100.0 * (expected_scores - missing_scores) / expected_scores, 2)
)
FROM coverage
ORDER BY missing_scores / expected_scores DESC, category;`;

function result(route, status, answer, rows = []) {
  return { route, status, answer, scope, rows };
}

export async function executeRoute(input, query) {
  const route = validateRoute(input);
  const { tool, args } = route;

  if (tool === 'unsupported') {
    return result(route, 'unsupported', '可以查询复核名单、指定样本的入选情况，或比较各类人工评分缺失率。');
  }

  if (tool === 'score_coverage') {
    const rows = await query(coverageSql);
    const answer = rows.map((row) => {
      const partial = row.scoredNeedingReview ? `，另有 ${row.scoredNeedingReview} 项已有分仍待核` : '';
      return `${row.category} 缺 ${row.missing}/${row.expected} 项（${row.missingPercent}%），覆盖率 ${row.coveragePercent}%${partial}`;
    }).join('\n');
    return result(route, 'ok', answer, rows);
  }

  const queue = await queueSelect();
  if (tool === 'list_review_queue') {
    const rows = await query(bind(`
      SELECT ${queueFields} FROM (${queue}) AS q
      WHERE (? IS NULL OR q.\`内容类别\` = ?)
        AND (? IS NULL OR q.\`入选档位\` = ?)
      ORDER BY q.\`复核顺序\``,
    [args.category ?? null, args.category ?? null, args.tier ?? null, args.tier ?? null]));
    if (!rows.length) {
      return result(route, 'empty_queue', '全局复核名单中没有符合筛选条件的条目。');
    }
    const answer = rows.map((row) => [
      `${row.position}. ${row.sampleNo} 号 · ${row.category} · ${row.tier}`,
      `组内第 ${row.categoryRank}/${row.categorySize}，日均新增 ${row.dailyNewViews} 次`,
      `待核 ${row.pendingDimensions}`,
    ].join('｜')).join('\n');
    return result(route, 'ok', answer, rows);
  }

  const [video] = await query(bind(`
    SELECT JSON_OBJECT(
      'sampleNo', v.sample_no, 'bvid', v.bvid, 'title', v.title, 'category', v.category,
      'entry', CASE WHEN q.\`样本编号\` IS NULL THEN NULL ELSE ${queueFields} END
    )
    FROM videos AS v
    LEFT JOIN (${queue}) AS q ON q.\`样本编号\` = v.sample_no
    WHERE v.sample_no = ?`, [args.sampleNo]));
  if (!video) {
    return result(route, 'not_found', `样本中找不到 ${args.sampleNo} 号视频。`);
  }
  if (!video.entry) {
    return result(route, 'not_selected', `${video.sampleNo} 号在原样本中，未进入全局前 10 条复核名单。`, [video]);
  }
  const row = video.entry;
  const answer = `${row.sampleNo} 号进入${row.tier}档。它在${row.category}中排第 ${row.categoryRank}/${row.categorySize}，日均新增播放 ${row.dailyNewViews} 次。待核维度为${row.pendingDimensions}。\n入选依据为${row.reason}。\n复核动作\n${row.actions}`;
  return result(route, 'ok', answer, [row]);
}

export async function answerQuestion(question, router, query) {
  let response;
  try {
    response = await router(question);
  } catch (error) {
    const status = error.name === 'TimeoutError' ? 'model_timeout' : 'model_error';
    const answer = status === 'model_timeout' ? '模型请求超时，请重试。'
      : '模型接口请求失败，请检查模型配置和网络后重试。';
    return result(null, status, answer);
  }
  let route;
  try {
    route = readRoute(response);
  } catch {
    return result(null, 'invalid_route', '模型返回的查询格式或参数无效，请改写问题后重试。');
  }
  return executeRoute(route, query);
}
