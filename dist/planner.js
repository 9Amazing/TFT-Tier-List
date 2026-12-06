'use strict';

(function () {
  const nameKey = (value) => value.toLowerCase().replace(/[^a-z0-9]/g, '');

  function resolveChampion(value, mapping) {
    const key = value.toLowerCase().trim();
    if (Object.hasOwn(mapping.champions, key)) return key;
    const matches = Object.entries(mapping.champions).filter(([, champion]) => nameKey(champion.name) === nameKey(key));
    return matches.length === 1 ? matches[0][0] : null;
  }

  function encodeTeam(values, mapping) {
    const ids = [...new Set(values.map(value => resolveChampion(value, mapping)))];
    if (!ids.length || ids.length > 10 || ids.includes(null) || !/^TFTSet\d+$/.test(mapping.set)) return null;
    const codes = ids.map(id => mapping.champions[id].code);
    if (codes.some(code => !/^[a-f0-9]{3}$/.test(code) || code === '000') || new Set(codes).size !== codes.length) return null;
    return `02${codes.sort().join('').padEnd(30, '0')}${mapping.set}`;
  }

  const planner = { resolveChampion, encodeTeam };
  if (typeof module === 'object') module.exports = planner;
  else window.TeamPlanner = planner;
})();
