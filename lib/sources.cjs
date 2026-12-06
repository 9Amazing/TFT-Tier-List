const { load } = require('cheerio');
const { academyBoard, academyGuides, coachUnits, unitId } = require('./lineups.cjs');

const sources = [
  { id: 'academy', name: 'TFT Academy', url: 'https://tftacademy.com/tierlist/comps', parse: academy },
  { id: 'analytics', name: 'TFT Analytics', url: 'https://tftanalytics.com/en/', parse: analytics },
  { id: 'coach', name: 'TFTCoach', url: 'https://tftcoach.com/comps', parse: coach },
];

const tidy = (value = '') => value.replace(/\s+/g, ' ').trim();
const patchFrom = (value) => value.match(/\b\d{1,2}\.\d{1,2}[a-z]?\b/i)?.[0] ?? null;
const distinct = (values) => [...new Set(values.filter(Boolean))];
const titleCase = (word) => word[0]?.toUpperCase() + word.slice(1);
const styleFrom = (value) => {
  if (/reroll|slow\s?roll/i.test(value)) return 'Reroll';
  if (/fast\s?8/i.test(value)) return 'Fast 8';
  if (/fast\s?9/i.test(value)) return 'Fast 9';
  if (/standard/i.test(value)) return 'Standard';
  if (/\bflex\b/i.test(value)) return 'Flex';
  return null;
};

function academy($) {
  const heading = $('title').text();
  const set = heading.match(/Set (\d+)/i)?.[1];
  const guides = academyGuides($);
  const rows = [];
  for (const link of $('a[href^="/tierlist/comps/set-"]').get()) {
    const element = $(link);
    const path = element.attr('href');
    const slug = path.match(/^\/tierlist\/comps\/set-(\d+)-([a-z\d-]+)$/i);
    const tier = element.closest('[id^="tier-"]').attr('id')?.match(/^tier-([SABCX])$/)?.[1];
    if (!slug || !tier || (set && slug[1] !== set)) continue;
    const guide = guides.get(path.split('/').pop());
    const lineup = academyBoard(guide?.finalComp);
    const early = academyBoard(guide?.earlyComp);
    const units = lineup.length ? distinct(lineup.map(unit => unit.id)) : distinct(element.find('img[src*="/champion_icons/"]').map((_, img) => unitId($(img).attr('src'))).get());
    const name = tidy(guide?.title) || slug[2].split('-').filter(Boolean).map(word => word === 'kda' ? 'K/DA' : titleCase(word)).join(' ');
    const carry = guide?.mainChampion?.apiName ?? units[0] ?? null;
    rows.push({ path, name, tier, units, carry, style: styleFrom(`${guide?.style ?? ''} ${name}`), isLineup: !!lineup.length, ...(lineup.length && { detail: { lineup, early } }) });
  }
  return { patch: patchFrom(heading), set, rows };
}

function analytics($) {
  const heading = $('title').text();
  const rows = [];
  $('.seo-prerender main section').each((_, section) => {
    const tier = tidy($(section).find('h2').first().text()).match(/^([SABCD]) Tier$/)?.[1];
    if (!tier) return;
    $(section).find('ol > li').each((__, item) => {
      const link = $(item).find('a').first();
      const path = link.attr('href');
      if (!path?.startsWith('/en/comps/')) return;
      const name = tidy(link.text());
      const notes = tidy($(item).text()).slice(name.length);
      const carryName = notes.match(/,\s*carry\s+(.+)$/i)?.[1] ?? null;
      rows.push({ path, name, tier, units: [], carryName, style: styleFrom(notes), isLineup: false });
    });
  });
  return { patch: patchFrom(heading), set: heading.match(/Set (\d+)/i)?.[1], rows };
}

function coach($) {
  const heading = $('h1').first().text();
  const rows = [];
  $('section.tier-row').each((_, section) => {
    const tier = $(section).attr('aria-labelledby')?.match(/^tier-([SABCD])$/)?.[1];
    if (!tier) return;
    $(section).find('a.comp-card').each((__, card) => {
      const link = $(card);
      const path = link.attr('href');
      if (!path?.startsWith('/comps/')) return;
      const stats = link.find('.comp-stats').text();
      const name = tidy(link.find('.comp-name').text());
      const lineup = coachUnits($, link.find('.row').first());
      const units = distinct(lineup.map(unit => unit.id));
      rows.push({
        path, name, tier, units, carryName: name.split('·')[1]?.trim() ?? null, style: null, isLineup: !!units.length,
        ...(lineup.length && { detail: { lineup } }),
        stats: { placement: stats.match(/avg\s+([\d.]+)/i)?.[1], top4: stats.match(/top 4\s+(\d+%)/i)?.[1] },
      });
    });
  });
  return { patch: patchFrom(heading), set: heading.match(/Set (\d+)/i)?.[1], rows };
}

function parseSource(source, html, checkedAt) {
  const { rows, patch, set } = source.parse(load(html));
  if (!rows.length || !patch || !set) throw new Error('Tier list could not be read');
  const seen = new Set();
  const comps = rows.filter(({ path, name }) => {
    if (!name || seen.has(path)) return false;
    seen.add(path);
    return true;
  }).map(({ path, ...row }) => ({ ...row, id: `${source.id}:${path}`, source: source.id, url: new URL(path, source.url).href, patch, set }));
  return { source: source.id, name: source.name, url: source.url, patch, set, checkedAt, status: 'live', comps };
}

module.exports = { sources, parseSource };
