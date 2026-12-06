const { test } = require('node:test');
const assert = require('node:assert/strict');
const snapshot = require('../dist/assets/catalog-snapshot.json');
const { catalogSources, parseCatalog } = require('../lib/catalog.cjs');

test('preserves separate item sources, rankings, and recipes', () => {
  const items = new Map(snapshot.items.map(source => [source.source, source.rows]));
  assert.ok(items.get('metabot').some(row => row.id === 'DA_AdaptiveHelm' && row.tier));
  assert.ok(items.get('opgg').some(row => row.id === 'DA_AdaptiveHelm' && row.top4 && !row.tier));
  assert.deepEqual(items.get('analytics').find(row => row.name === 'Adaptive Helm').recipe, ['Tear of the Goddess', 'Negatron Cloak']);
});

test('preserves augment variants and differentiates rarity from rank', () => {
  const source = catalogSources.augments[0];
  const html = `<title>Set 19 Augments</title><div class="seo-prerender"><main>
    <section><h2>Gold (2)</h2><ul><li><strong>Test+</strong> (A tier): Effect.</li><li><strong>Test++</strong> (S tier): Effect.</li></ul></section>
  </main></div>`;
  assert.deepEqual(parseCatalog(source, html, '2026-12-06').rows, [
    { name: 'Test+', rarity: 'gold', tier: 'A' },
    { name: 'Test++', rarity: 'gold', tier: 'S' },
  ]);
});

test('uses champion IDs to keep variants separate in BIS', () => {
  const coach = snapshot.bis[0];
  assert.equal(coach.set, '19');
  const akali = coach.rows.filter(row => row.name.startsWith('Akali'));
  assert.equal(new Set(akali.map(row => row.id)).size, 2);
  assert.ok(akali.every(row => row.items.length));
});
