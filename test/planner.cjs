const { test } = require('node:test');
const assert = require('node:assert/strict');
const { encodeTeam, resolveChampion } = require('../dist/planner.js');
const mapping = require('../dist/assets/planner-19.json');

test('matches a published Set 19 Team Planner code', () => {
  const team = ['DA_Ashe19', 'DA_Bard19', 'DA_Galio19', 'DA_Jax19', 'DA_KSante19', 'DA_Renekton19', 'DA_Vi19', 'DA_Zac19'];
  assert.equal(encodeTeam(team.reverse(), mapping), '023f23f4400407411424438442000000TFTSet19');
});

test('forces a deliberate choice for missing mapping and oversized teams', () => {
  const ids = Object.keys(mapping.champions);
  assert.equal(encodeTeam(ids.slice(0, 11), mapping), null);
  assert.equal(encodeTeam([ids[0], 'unknown'], mapping), null);
  assert.equal(encodeTeam([], mapping), null);
  assert.equal(encodeTeam([ids[0], ids[0]], mapping), encodeTeam([ids[0]], mapping));
});

test('distinguishes both Akali variants and accepts punctuation variants', () => {
  assert.equal(resolveChampion('Akali', mapping), null);
  assert.equal(resolveChampion('Akali (K/DA)', mapping), 'da_akalikda19');
  assert.equal(resolveChampion('Akali (True Damage)', mapping), 'da_akali_truedamage19');
  assert.equal(resolveChampion('ksante', mapping), 'da_ksante19');
});
