const { load } = require('cheerio');
const { unitId } = require('./lineups.cjs');

const tidy = (value = '') => value.replace(/\s+/g, ' ').trim();
const numberText = (value = '') => /^\d[\d,.]*(?:%)?$/.test(tidy(value)) ? tidy(value) : undefined;
const patchIn = (value) => value.match(/\bpatch\s+(\d+\.\d+[a-z]?)/i)?.[1];
const setIn = (value) => value.match(/\bSet\s+(\d+)/i)?.[1];

const catalogSources = {
  items: [
    { id: 'metabot', name: 'MetaBot', url: 'https://metabot.gg/en/TFT/19/items/tier', parse: metaBotItems },
    { id: 'opgg', name: 'OP.GG', url: 'https://op.gg/tft/meta-trends/item?tier=ALL', parse: opggItems },
    { id: 'analytics', name: 'TFT Analytics', url: 'https://tftanalytics.com/en/items', parse: analyticsItems },
  ],
  augments: [
    { id: 'analytics', name: 'TFT Analytics', url: 'https://tftanalytics.com/en/augments', parse: analyticsAugments },
    { id: 'opgg', name: 'OP.GG', url: 'https://op.gg/tft/meta-trends/augments', parse: opggAugments },
  ],
  bis: [
    { id: 'coach', name: 'TFTCoach', url: 'https://tftcoach.com/champions', parse: coachBis },
  ],
};

function metaBotItems($) {
  const rows = $('tbody tr').map((_, tr) => {
    const cells = $(tr).children('td');
    const link = cells.eq(1).find('a').first();
    const id = link.attr('href')?.match(/^\/en\/TFT\/item\/19\/([\w]+)\/overview$/)?.[1];
    const name = tidy(link.text());
    const tier = cells.eq(2).find('svg[data-tier]').first().attr('data-tier');
    if (!id || !name || !/^[SABCDF]$/.test(tier ?? '')) return null;
    const recipe = cells.eq(3).find('img[alt]').map((__, img) => tidy($(img).attr('alt'))).get().filter(Boolean);
    return { id, name, tier, recipe, place: numberText(cells.eq(4).text()), top4: numberText(cells.eq(5).text()), win: numberText(cells.eq(6).text()), pick: numberText(cells.eq(7).text()) };
  }).get();
  return { set: '19', rows };
}

function opggItems($) {
  const rows = $('tbody tr').map((_, tr) => {
    const cells = $(tr).children('td');
    const link = cells.eq(0).find('a[href^="/tft/meta-trends/item/"]').first();
    const id = link.attr('href')?.match(/^\/tft\/meta-trends\/item\/([\w]+)$/)?.[1];
    const name = tidy(link.attr('aria-label') ?? link.text());
    if (!id || !name) return null;
    return { id, name, place: numberText(cells.eq(1).text()), top4: numberText(cells.eq(2).text()), win: numberText(cells.eq(3).text()), games: numberText(cells.eq(4).text()) };
  }).get();
  const patch = patchIn($('meta[name="description"]').attr('content') ?? '');
  return { set: patch?.split('.')[0], patch, rows };
}

function analyticsItems($) {
  const categories = { Components: 'component', 'Combined items': 'craftable', 'Radiant items': 'radiant', 'Artifact items': 'artifact', Emblems: 'emblem', 'Other items': 'other' };
  const rows = [];
  $('.seo-prerender main section').each((_, el) => {
    const category = categories[tidy($(el).children('h2').first().text()).replace(/\s*\(\d+\)$/, '')];
    if (!category) return;
    $(el).find('li').each((__, li) => {
      const a = $(li).find('a[href^="/en/items/"]').first();
      const name = tidy(a.text());
      if (!name) return;
      const parts = tidy($(li).text()).slice(name.length).replace(/^:\s*/, '').split(/\s+\+\s+/);
      rows.push({ name, category, recipe: category === 'craftable' && parts.length === 2 ? parts : [] });
    });
  });
  return { set: setIn($('title').text()), rows };
}

function analyticsAugments($) {
  const rows = [];
  $('.seo-prerender main section').each((_, section) => {
    const rarity = tidy($(section).children('h2').first().text()).match(/^(Prismatic|Gold|Silver)\b/)?.[1].toLowerCase();
    if (!rarity) return;
    $(section).find('ul > li').each((__, li) => {
      const name = tidy($(li).find('strong').first().text());
      if (!name) return;
      const tier = tidy($(li).text()).slice(name.length).match(/^\s*\(([SABCD]) tier\)/i)?.[1].toUpperCase();
      rows.push({ name, rarity, tier });
    });
  });
  return { set: setIn($('title').text()), rows };
}

function opggAugments($) {
  const ranks = { e84057: 'OP', '8057e9': 'S', eb9c00: 'A', '9aa4af': 'B', a88a67: 'C' };
  const rows = [];
  let set;
  $('[data-slot="card"]:has(img[src*="/tft-augment/"])').each((_, card) => {
    const color = $(card).children().first().attr('class')?.match(/bg-\[#([a-f0-9]{6})\]/i)?.[1].toLowerCase();
    const tier = ranks[color];
    if (!tier) return;
    $(card).find('[data-slot="tooltip-trigger"][aria-label]:has(img[src*="/tft-augment/"])').each((__, element) => {
      const icon = $(element).find('img').attr('src');
      set ??= icon?.match(/\/set\/(\d+)\/tft-augment\//)?.[1];
      const name = tidy($(element).attr('aria-label'));
      if (name) rows.push({ name, tier });
    });
  });
  const patch = patchIn($('meta[name="description"]').attr('content') ?? '');
  return { set, patch, rows };
}

function coachBis($) {
  const rows = $('tbody tr').map((_, tr) => {
    const cells = $(tr).children('td');
    const champion = cells.eq(1).find('img').first();
    const id = unitId(champion.attr('src'));
    const name = tidy(champion.attr('alt') ?? cells.eq(1).text());
    const cost = Number(tidy(cells.eq(2).text()));
    if (!id || !name || !Number.isInteger(cost) || cost < 1) return null;
    const items = cells.last().find('img[src*="/items/"]').map((__, icon) => ({ id: unitId($(icon).attr('src')), name: tidy($(icon).attr('alt')) })).get().filter(item => item.name);
    return { id, name, cost, items, games: numberText(cells.eq(7).text()) };
  }).get();
  const heading = $('h1').first().text();
  return { set: setIn(heading), patch: heading.match(/\b\d+\.\d+[a-z]?\b/)?.[0], rows };
}

function parseCatalog(source, html, checkedAt) {
  const data = source.parse(load(html));
  if (!data.set || !data.rows.length) throw new Error(`Catalog missing for ${source.name}`);
  return { source: source.id, name: source.name, url: source.url, status: 'live', checkedAt, ...data };
}

module.exports = { catalogSources, parseCatalog };
