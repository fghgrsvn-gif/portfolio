import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { boundaries, bundleFor, compareProductLimitGuard, contentCases, exerciseBoundary, scoreResult, topic } from './cases.mjs';
import { buildEnrichment } from './report-enrichment.mjs';

const { values } = parseArgs({ options: {
  live: { type: 'boolean' }, case: { type: 'string', multiple: true }, all: { type: 'boolean' },
} });
if (values.case && values.all) throw new Error('Choose --case or --all.');
const selectedIds = values.case ?? (values.live && !values.all ? ['F01'] : undefined);
const selected = selectedIds ? Array.from(new Set(selectedIds), id => {
  const scenario = contentCases.find(item => item.id === id);
  if (!scenario) throw new Error(`Unknown case: ${id}`);
  return scenario;
}) : contentCases;

const liveEnv = Object.fromEntries(['CM_AI_CHAT_URL', 'CM_AI_MODEL', 'CM_AI_API_KEY']
  .map(key => [key, process.env[key]]));
if (values.live) {
  if (Object.values(liveEnv).some(value => !value?.trim())) {
    throw new Error('Live evaluation requires CM_AI_CHAT_URL, CM_AI_MODEL and CM_AI_API_KEY.');
  }
  let endpoint;
  try { endpoint = new URL(liveEnv.CM_AI_CHAT_URL); } catch { throw new Error('Invalid HTTPS endpoint.'); }
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
    throw new Error('Use an HTTPS endpoint without embedded credentials, query parameters or fragments.');
  }
  console.log(`Live evaluation will make at most ${selected.length} provider requests.`);
}

async function evaluate(scenario, bundle, useAI) {
  const started = performance.now();
  const result = await buildEnrichment({ topic, useAI }, bundle, { env: useAI ? liveEnv : {} });
  return { ...scoreResult(scenario, bundle, result), durationMs: Math.round(performance.now() - started) };
}

const content = [];
for (const [index, scenario] of selected.entries()) {
  const bundle = bundleFor(scenario.entries);
  const inputSha256 = createHash('sha256').update(JSON.stringify(bundle)).digest('hex');
  const record = { ...scenario, inputSha256, rule: await evaluate(scenario, bundle, false) };
  if (values.live) {
    if (index > 0) await delay(10_000);
    record.ai = await evaluate(scenario, bundle, true);
    console.log(`${scenario.id} ${record.ai.aiStatus} (${record.ai.durationMs} ms)`);
  }
  content.push(record);
}

const boundaryResults = await Promise.all(boundaries.map(exerciseBoundary));
const fix = await compareProductLimitGuard();
const report = { mode: values.live ? 'live' : 'offline', generatedAt: new Date().toISOString(), topic,
  content, boundaries: boundaryResults, productLimitRegression: fix };

function counts(scores) {
  return { covered: scores.reduce((sum, score) => sum + score.coveredCount, 0),
    total: scores.reduce((sum, score) => sum + score.requiredCount, 0),
    passed: scores.filter(score => score.pass).length, count: scores.length };
}

function summarize({ covered, total, passed, count }) {
  return `关键片段覆盖 ${covered}/${total}，完整通过 ${passed}/${count}。`;
}

const ruleCounts = counts(content.map(item => item.rule));
const aiCounts = values.live ? counts(content.map(item => item.ai)) : null;
const used = content.filter(item => item.ai?.aiStatus === 'used');
const usedCount = used.length;
const ruleLine = values.live ? `普通规则版${summarize(ruleCounts)}` : `普通规则版（本地执行）${summarize(ruleCounts)}`;
const aiLine = values.live ? `真实服务路径（含回退）${summarize(aiCounts)} AI 编排生效 ${usedCount}/${content.length}。`
  : '真实模型对照待联调。以下系统边界与改版对照使用模拟服务响应。';

const lines = [
  '# 彩镜资料解读评测报告', '', `模式：${values.live ? '真实服务联调' : '离线基线与回归'}`, '',
  ruleLine, '', aiLine, '',
  ...(usedCount ? [`仅对成功使用 AI 的同一批用例，普通版${summarize(counts(used.map(item => item.rule)))} AI 版${summarize(counts(used.map(item => item.ai)))}`, ''] : []),
  '覆盖率根据预先登记的预期片段计算。完整通过要求全部命中、片段可溯源、选中的商品配方带对应限制。',
  '这是固定资料组合下的内部评测。用例复用了部分条目，数据规模不足以评估整体用户体验。', '',
  '## 资料对照', '',
  values.live ? '| 用例 | 用户任务 | 普通版覆盖 | AI 路径覆盖 | AI 状态 | 普通版缺项 | AI 路径缺项 |'
    : '| 用例 | 用户任务 | 普通版覆盖 | 普通版缺项 |',
  values.live ? '|---|---|---|---|---|---|---|' : '|---|---|---|---|',
  ...content.map(item => {
    const rule = `${item.rule.coveredCount}/${item.rule.requiredCount}`;
    const missing = item.rule.missing.join('、') || '无';
    if (!item.ai) return `| ${item.id} | ${item.task} | ${rule} | ${missing} |`;
    return `| ${item.id} | ${item.task} | ${rule} | ${item.ai.coveredCount}/${item.ai.requiredCount} | ${item.ai.aiStatus} | ${missing} | ${item.ai.missing.join('、') || '无'} |`;
  }), '', '## 系统边界（模拟响应）', '',
  `通过 ${boundaryResults.filter(item => item.pass).length}/${boundaryResults.length}。`, '',
  ...boundaryResults.map(item => `- ${item.id} ${item.name}。状态 ${item.actual}，${item.pass ? '通过' : '失败'}。`),
  '', '## 错例复盘（同一模拟响应）', '',
  '用例包含一个商品配方片段和另一个成分的限制。旧规则只要求任意一条限制，修订规则要求商品和限制来自同一条目与修订。', '',
  `- 改前状态 **${fix.before.status}**。缺对应限制的商品为 ${fix.before.missingProducts.join('、') || '无'}。`,
  `- 改后状态 **${fix.after.status}**。${fix.after.matchesRule ? '输出与普通规则版一致。' : '输出与普通规则版有差异。'}`,
  `- 同商品配方与限制配对时，状态 **${fix.validStatus}**。`,
  `- 此项回归${fix.pass ? '通过' : '失败'}。`, '',
  '逐用例的资料 ID、来源 ID 和输出指纹见同名 JSON。', '',
];

const root = new URL('../reports/', import.meta.url);
await mkdir(root, { recursive: true });
const filename = values.live ? `live-${Date.now()}` : selectedIds ? `offline-${selected.map(item => item.id).join('-')}` : 'offline';
await writeFile(new URL(`${filename}.json`, root), JSON.stringify(report, null, 2) + '\n');
await writeFile(new URL(`${filename}.md`, root), lines.join('\n'));
console.log(ruleLine);
console.log(aiLine);
console.log(`Reports: reports/${filename}.md and reports/${filename}.json`);
if (boundaryResults.some(item => !item.pass) || !fix.pass || (values.live && usedCount === 0)) process.exitCode = 1;
