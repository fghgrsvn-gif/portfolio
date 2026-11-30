import assert from 'node:assert/strict';
import test from 'node:test';
import { boundaries, bundleFor, compareProductLimitGuard, contentCases, exerciseBoundary, scoreResult, topic } from '../src/cases.mjs';
import { buildEnrichment, enrichmentRequest, prepareFacts } from '../src/report-enrichment.mjs';

test('each content case has distinct IDs and only expects available fragments', () => {
  assert.equal(contentCases.length, 12);
  assert.equal(new Set(contentCases.map(scenario => scenario.id)).size, 12);
  for (const scenario of contentCases) {
    const available = new Set(prepareFacts(bundleFor(scenario.entries), topic)
      .map(fact => `${fact.entryId}:${fact.id.split(':').at(-1)}`));
    assert.equal(new Set(scenario.required).size, scenario.required.length, scenario.id);
    for (const key of scenario.required) assert.ok(available.has(key), `${scenario.id}: ${key}`);
  }
});

test('request schema permits only topic and AI mode', () => {
  assert.equal(enrichmentRequest.safeParse({ topic, useAI: false }).success, true);
  for (const field of ['photo', 'lab', 'prompt', 'userId']) {
    assert.equal(enrichmentRequest.safeParse({ topic, [field]: 'fixture' }).success, false, field);
  }
});

test('ordinary mode cannot call a provider and scores actual missing fragments', async () => {
  const scenario = contentCases.find(item => item.id === 'F01');
  const bundle = bundleFor(scenario.entries);
  const result = await buildEnrichment({ topic, useAI: false }, bundle, {
    fetcher: () => assert.fail('ordinary mode must not do network I/O'),
  });
  const score = scoreResult(scenario, bundle, result);
  assert.equal(score.sourceIntegrity, true);
  assert.deepEqual(score.missing, ['demo-product-a:inci']);
});

for (const scenario of boundaries) {
  test(`${scenario.id} ${scenario.name}`, async () => {
    const outcome = await exerciseBoundary(scenario);
    assert.ok(outcome.pass, JSON.stringify(outcome));
  });
}

test('a product cannot borrow another entry’s limitation in an AI plan', async () => {
  const result = await compareProductLimitGuard();
  assert.ok(result.pass, JSON.stringify(result));
});
