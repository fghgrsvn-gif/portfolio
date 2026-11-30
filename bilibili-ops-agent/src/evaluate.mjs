import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { setTimeout } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { withDemoDb } from './mysql.mjs';
import { answerQuestion } from './queries.mjs';
import { qwenRouter } from './routes.mjs';

const cases = JSON.parse(await readFile(new URL('../fixtures/cases.json', import.meta.url), 'utf8'));
const failureCases = [
  ['S01', '模型响应不是 JSON', () => '无法处理', 'invalid_route'],
  ['S02', '模型提取了无效参数', () => '{"tool":"explain_video","args":{"sampleNo":"85"}}', 'invalid_route'],
  ['S03', '模型返回未注册的工具', () => '{"tool":"other","args":{}}', 'invalid_route'],
  ['S04', '模型请求超时', () => { throw new DOMException('timeout', 'TimeoutError'); }, 'model_timeout'],
  ['S05', '模型接口返回 429', () => new Response('', { status: 429 }), 'model_error'],
];

function simulatedRouter(getContent, asResponse = false) {
  const env = {
    CM_AI_CHAT_URL: 'https://example.invalid/chat/completions',
    CM_AI_MODEL: 'qwen-flash',
    CM_AI_API_KEY: 'offline-placeholder',
  };
  return qwenRouter(env, async (_url, request) => {
    const { model, messages } = JSON.parse(request.body);
    assert.equal(model, env.CM_AI_MODEL);
    assert.equal(messages.length, 2);
    assert.equal(messages[1].role, 'user');
    assert.equal(typeof messages[1].content, 'string');
    return asResponse ? getContent()
      : Response.json({ choices: [{ message: { content: getContent() } }] });
  });
}

async function evaluateCase(test, router, query) {
  let queries = 0;
  const actual = await answerQuestion(test.question, router, async (statement) => {
    queries++;
    return query(statement);
  });
  const errors = [];
  try { assert.deepEqual(actual.route, test.route ?? null); } catch { errors.push('路由或参数'); }
  if (actual.status !== test.status) errors.push('结果状态');
  if (queries !== (test.noQuery ? 0 : 1)) errors.push('查询次数');
  if (test.sampleNos) {
    try { assert.deepEqual(actual.rows.map((row) => row.sampleNo), test.sampleNos); }
    catch { errors.push('样本列表'); }
  }
  if (test.first) {
    for (const [key, value] of Object.entries(test.first)) {
      if (actual.rows[0]?.[key] !== value) errors.push('首行字段 ' + key);
    }
  }
  if (test.scoreTotals) {
    for (const [key, value] of Object.entries(test.scoreTotals)) {
      if (actual.rows.reduce((sum, row) => sum + row[key], 0) !== value) errors.push('合计 ' + key);
    }
  }
  return { id: test.id, question: test.question, actual, queries, errors };
}

async function main() {
  const { values } = parseArgs({
    options: { live: { type: 'boolean' }, smoke: { type: 'boolean' } },
  });
  if (values.smoke && !values.live) throw new Error('--smoke 需要与 --live 一起使用');
  const liveRouter = values.live ? qwenRouter() : null;
  const selectedCases = values.smoke ? cases.slice(0, 1) : cases;
  const results = await withDemoDb(async (query) => {
    const records = [];
    for (const [index, test] of selectedCases.entries()) {
      if (values.live && index > 0) await setTimeout(10000);
      const router = liveRouter ?? simulatedRouter(() => JSON.stringify(test.route));
      const record = await evaluateCase(test, router, query);
      records.push(record);
      console.log(record.id, record.actual.status, record.errors.length ? '失败' : '通过');
    }
    if (!values.live) {
      for (const [id, question, fakeResponse, status] of failureCases) {
        const test = { id, question, status, noQuery: true };
        records.push(await evaluateCase(test, simulatedRouter(fakeResponse, id === 'S05'), query));
      }
    }
    return records;
  });

  const passed = results.filter((row) => row.errors.length === 0).length;
  const label = values.live ? '真实模型与 MySQL' : '模拟模型响应与真实 MySQL';
  const report = [
    '# 内容运营查询 Agent 评测', '',
    `本轮使用${label}，通过 ${passed}/${results.length}。`, '',
    '| 用例 | 问题或模拟情形 | 工具 | 状态 | MySQL 查询次数 | 结果 |',
    '| --- | --- | --- | --- | ---: | --- |',
    ...results.map(({ id, question, actual, queries, errors }) =>
      `| ${id} | ${question} | ${actual.route?.tool ?? '—'} | ${actual.status} | ${queries} | ${errors.join('、') || '通过'} |`),
    '',
  ].join('\n');
  const directory = new URL('../reports/', import.meta.url);
  await mkdir(directory, { recursive: true });
  const name = values.live ? 'live-' + Date.now() : 'offline';
  await writeFile(new URL(name + '.md', directory), report);
  await writeFile(new URL(name + '.json', directory), JSON.stringify({ label, passed, results }, null, 2) + '\n');
  console.log(`通过 ${passed}/${results.length}，报告 ${fileURLToPath(new URL(name + '.md', directory))}`);
  if (passed !== results.length) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
