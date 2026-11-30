import { readFileSync } from 'node:fs';
import { buildEnrichment, missingProductLimits, prepareFacts } from './report-enrichment.mjs';

function readFixture(name) {
  return JSON.parse(readFileSync(new URL(`../fixtures/${name}`, import.meta.url), 'utf8'));
}

export const contentCases = readFixture('cases.json');
const seed = readFixture('knowledge.json');
export const topic = 'formula';
const mockEnv = {
  CM_AI_CHAT_URL: 'https://mock.invalid/v1/chat/completions',
  CM_AI_API_KEY: 'test-only',
  CM_AI_MODEL: 'mock',
};

export function bundleFor(ids) {
  const entries = ids.map(id => {
    const entry = seed.entries.find(candidate => candidate.id === id);
    if (!entry) throw new Error(`Unknown fixture entry: ${id}`);
    return { ...entry, revision: 1 };
  });
  const sourceIds = new Set(entries.flatMap(entry => entry.sourceIds));
  return { entries, sources: seed.sources.filter(source => sourceIds.has(source.id)) };
}

function fragmentKey(fact) {
  return `${fact.entryId}:${fact.id.split(':').at(-1)}`;
}

export function scoreResult(scenario, bundle, result) {
  const allowed = new Map(prepareFacts(bundle, topic).map(fact => [fact.id, fact]));
  const displayed = result.sections.flatMap(group => group.facts);
  const references = new Set(result.sources.map(source => source.id));
  const sourceIntegrity = displayed.every(fact => {
    const original = allowed.get(fact.id);
    return original && original.text === fact.text && fact.sourceIds.length > 0
      && original.sourceIds.join('|') === fact.sourceIds.join('|') && fact.sourceIds.every(id => references.has(id));
  });
  const keys = new Set(displayed.map(fragmentKey));
  const covered = scenario.required.filter(key => keys.has(key));
  const missing = scenario.required.filter(key => !keys.has(key));
  const missingLimits = missingProductLimits(result.sections);
  return {
    requiredCount: scenario.required.length,
    coveredCount: covered.length,
    missing,
    sourceIntegrity,
    missingProductLimits: missingLimits,
    pass: missing.length === 0 && sourceIntegrity && missingLimits.length === 0,
    groups: result.sections.map(group => ({ heading: group.heading, ids: group.facts.map(fact => fact.id) })),
    sourceIds: [...references],
    snapshot: result.snapshot,
    aiStatus: result.ai.status,
    model: result.ai.model,
  };
}

function reply(factIds) {
  return Response.json({ choices: [{ message: { content: JSON.stringify({
    groups: [{ heading: '商品配方识读', factIds }],
  }) } }] });
}

const product = 'demo-product-a:1';
const ingredient = 'demo-ingredient-a:1';
const pair = [`${product}:formula`, `${product}:limit0`];

export const boundaries = [
  { id: 'S01', name: '没有已发布资料', expected: 'not-configured', empty: true },
  { id: 'S02', name: '草稿不进入候选资料', expected: 'used', draft: true, response: () => reply(pair) },
  { id: 'S03', name: '模型返回不存在的 ID', expected: 'fallback', response: () => reply(['unknown:1:limit0']) },
  { id: 'S04', name: '模型重复选择片段', expected: 'fallback', response: () => reply([pair[0], pair[1], pair[1]]) },
  { id: 'S05', name: '没有任何限制片段', expected: 'fallback', response: () => reply([pair[0]]) },
  { id: 'S06', name: '模型输出无法解析', expected: 'fallback', response: () => new Response('not json') },
  { id: 'S07', name: '模拟请求超时', expected: 'fallback', response: () => { throw new DOMException('Fixture timeout', 'TimeoutError'); } },
  { id: 'S08', name: '模拟模型服务限流 429', expected: 'fallback', response: () => new Response(null, { status: 429 }) },
];

export async function exerciseBoundary(scenario) {
  const bundle = bundleFor(scenario.empty ? [] : ['demo-product-a', 'demo-ingredient-a']);
  if (scenario.draft) {
    bundle.entries.push({ ...bundle.entries[1], id: 'draft-fixture', status: 'draft' });
  }
  let calls = 0;
  let sentDraft = false;
  const fetcher = async (_url, options) => {
    calls++;
    const request = JSON.parse(options.body);
    sentDraft = JSON.parse(request.messages[1].content).facts.some(fact => fact.entryId === 'draft-fixture');
    return scenario.response();
  };
  const result = await buildEnrichment({ topic, useAI: true }, bundle, { env: mockEnv, fetcher });
  const rule = await buildEnrichment({ topic, useAI: false }, bundle, { env: {} });
  const matchesRule = result.snapshot === rule.snapshot;
  const correctBehavior = scenario.empty ? calls === 0 && result.sections.length === 0
    : calls === 1 && !sentDraft && (scenario.expected === 'used' ? !missingProductLimits(result.sections).length : matchesRule);
  return { id: scenario.id, name: scenario.name, expected: scenario.expected,
    actual: result.ai.status, calls, pass: result.ai.status === scenario.expected && correctBehavior };
}

export async function compareProductLimitGuard() {
  const bundle = bundleFor(['demo-product-a', 'demo-ingredient-a']);
  const input = { topic, useAI: true };
  // The ingredient's limitation is valid evidence, but it belongs to a different entry.
  const fetcher = async () => reply([pair[0], `${ingredient}:limit0`]);
  const before = await buildEnrichment(input, bundle, { env: mockEnv, fetcher, requireProductLimits: false });
  const after = await buildEnrichment(input, bundle, { env: mockEnv, fetcher });
  const valid = await buildEnrichment(input, bundle, { env: mockEnv, fetcher: async () => reply(pair) });
  const rule = await buildEnrichment({ topic, useAI: false }, bundle, { env: {} });
  return {
    fixture: [pair[0], `${ingredient}:limit0`],
    before: { status: before.ai.status, missingProducts: missingProductLimits(before.sections) },
    after: { status: after.ai.status, matchesRule: after.snapshot === rule.snapshot },
    validStatus: valid.ai.status,
    pass: before.ai.status === 'used' && missingProductLimits(before.sections).length === 1
      && after.ai.status === 'fallback' && after.snapshot === rule.snapshot && valid.ai.status === 'used',
  };
}
