const unitId = (url = '') => url.match(/\/(DA_[\w]+)\.(?:png|webp)(?:[?#]|$)/i)?.[1];
const compact = (text) => text.trim().replace(/\s+/g, ' ');
const validId = (value) => typeof value === 'string' && /^DA_[\w]+$/i.test(value);

function itemIcon($, image) {
  const name = $(image).attr('alt');
  const id = unitId($(image).attr('src'));
  return id || name ? { ...(id && { id }), ...(name && { name: compact(name) }) } : null;
}

function academyGuides($) {
  const guides = new Map();
  for (const script of $('script[type="application/json"]').get()) {
    const body = $(script).html();
    if (!body?.includes('finalComp') || !body.includes('compSlug')) continue;
    try {
      const data = JSON.parse(JSON.parse(body).body);
      for (const guide of data.guides ?? []) {
        if (guide.isPublic === true && guide.compSlug && Array.isArray(guide.finalComp)) guides.set(guide.compSlug, guide);
      }
    } catch { /* Continue with the visible tier-list cards. */ }
  }
  return guides;
}

function academyBoard(units) {
  return (Array.isArray(units) ? units : []).filter(unit => validId(unit?.apiName)).map(unit => ({
    id: unit.apiName,
    items: (Array.isArray(unit.items) ? unit.items : []).filter(validId).map(id => ({ id })),
    ...(Number.isInteger(unit.stars) && unit.stars > 0 && unit.stars <= 4 && { stars: unit.stars }),
    ...(Number.isInteger(unit.boardIndex) && unit.boardIndex >= 0 && unit.boardIndex < 28 && { position: unit.boardIndex }),
  }));
}

function coachUnits($, root) {
  return root.find('.champ:has(> img)').map((_, unit) => {
    const image = $(unit).children('img').first();
    const id = unitId(image.attr('src'));
    if (!id) return null;
    return { id, items: $(unit).find('.items img').map((__, item) => itemIcon($, item)).get() };
  }).get();
}

function coachDetail($) {
  const rows = $('.hexboard').first().children('.hexrow');
  if (rows.length !== 4 || rows.toArray().some(row => $(row).find('.hex').length !== 7)) return null;
  const lineup = rows.find('.hex').map((position, hex) => {
    const id = unitId($(hex).find('.inner > img').attr('src'));
    return id ? { id, position, items: $(hex).find('.its img').map((_, icon) => itemIcon($, icon)).get() } : null;
  }).get();
  return lineup.length ? { lineup, approximate: true } : null;
}

function analyticsDetail($) {
  const article = $('.seo-prerender article').first();
  const traits = article.children('h2').filter((_, el) => compact($(el).text()) === 'Traits').next('ul').find('a').map((_, item) => compact($(item).text())).get();
  const akaliTraits = traits.filter(trait => trait === 'K/DA' || trait === 'True Damage');
  const set19 = /\bSet 19\b/i.test(article.children('h1').text());
  const units = article.children('h2').filter((_, el) => compact($(el).text()) === 'Units and items').next('ul');
  const lineup = units.children('li').map((_, entry) => {
    const unit = $(entry).find('a[href^="/en/champions/"]').first();
    const name = compact(unit.text());
    if (!name) return null;
    const slug = unit.attr('href')?.split('/').pop() ?? '';
    const variant = /^akali-(kda|true-damage)$/.exec(slug)?.[1] ?? (name === 'Akali' && akaliTraits.length === 1 ? akaliTraits[0] === 'K/DA' ? 'kda' : 'true-damage' : null);
    const id = !set19 ? undefined : variant === 'kda' ? 'DA_AkaliKDA19' : variant === 'true-damage' ? 'DA_Akali_TrueDamage19' : undefined;
    const items = $(entry).find('a[href^="/en/items/"]').map((__, item) => ({ name: compact($(item).text()) })).get();
    return { name, ...(id && { id }), items };
  }).get();
  return lineup.length ? { lineup, traits } : null;
}

module.exports = { academyBoard, academyGuides, analyticsDetail, coachDetail, coachUnits, unitId };
