'use strict';

window.CompCatalog = (() => {
  const $ = selector => document.querySelector(selector);
  const options = {
    items: { title: 'สำรวจไอเทม', label: 'ไอเทม', search: 'ค้นหาไอเทมหรือส่วนผสม…', note: 'เทียบอันดับ อันดับเฉลี่ย และสูตรผสม', categories: { craftable: 'ไอเทมผสม', radiant: 'Radiant', artifact: 'Artifact', emblem: 'Emblem', component: 'ชิ้นส่วน', other: 'อื่น ๆ' } },
    augments: { title: 'สำรวจ Augments', label: 'Augment', search: 'ค้นหาชื่อหรือเอฟเฟกต์…', note: 'เทียบ Tier และดูเอฟเฟกต์ก่อนเลือก', categories: { silver: 'Silver', gold: 'Gold', prismatic: 'Prismatic' } },
    bis: { title: 'หาไอเทมให้แชมเปี้ยน', label: 'แชมเปี้ยน', search: 'ค้นหาแชมเปี้ยนหรือชื่อไอเทม…', note: 'ชุดไอเทมแนะนำจาก TFTCoach และตัวเลือกตามคอมป์', categories: { 1: '1 ทอง', 2: '2 ทอง', 3: '3 ทอง', 4: '4 ทอง', 5: '5 ทอง', 7: '7 ทอง' } },
  };
  const ranks = ['OP', 'S', 'A', 'B', 'C', 'D', 'F'];
  const sourceClass = { opgg: 'catalog-opgg', metabot: 'catalog-metabot', analytics: 'source-analytics', coach: 'source-coach' };
  const pageSize = 12;
  const data = new Map();
  const requested = new Map();
  const expanded = new Set();
  let context;
  let current;
  let rows = [];
  let snapshot;
  let augmentData;
  let augmentRequest;
  let selectedCategory = '';
  const spelling = value => String(value ?? '').toLowerCase().replace(/[^a-z0-9+\u0e00-\u0e7f]/g, '');
  const state = () => context.getState();
  const isActive = () => current && state().view === current;
  const e = value => context.escape(value);

  function setup(nextContext) {
    context = nextContext;
    for (const control of ['#catalog-search', '#catalog-source', '#catalog-sort']) {
      $(control).addEventListener('input', () => { expanded.clear(); redraw(); });
    }
    $('#catalog-refresh').addEventListener('click', () => loadView(current, true));
    $('#catalog-panel').addEventListener('click', event => {
      const button = event.target.closest('button');
      if (!button) return;
      const { catalogCategory, catalogOpen, catalogMore } = button.dataset;
      if (catalogCategory !== undefined) {
        selectedCategory = catalogCategory;
        expanded.clear();
        redraw();
        [...document.querySelectorAll('[data-catalog-category]')].find(control => control.dataset.catalogCategory === catalogCategory)?.focus();
      }
      if (catalogOpen) showRow(catalogOpen);
      if (catalogMore) {
        expanded.add(catalogMore);
        redraw();
        const section = [...document.querySelectorAll('[data-catalog-group]')].find(element => element.dataset.catalogGroup === catalogMore);
        section?.querySelectorAll('[data-catalog-open]')[pageSize]?.focus({ preventScroll: true });
      }
    });
    $('#catalog-modal').addEventListener('click', event => {
      const button = event.target.closest('button');
      if (button?.hasAttribute('data-close-catalog')) $('#catalog-modal').close();
      if (button?.dataset.compFromCatalog) {
        const comp = context.getComps().find(entry => entry.id === button.dataset.compFromCatalog);
        if (comp) { $('#catalog-modal').close(); context.showDetails(comp); }
      }
    });
  }

  function open(view) {
    if (current !== view) {
      current = view;
      expanded.clear();
      selectedCategory = '';
      const config = options[view];
      $('#catalog-heading').textContent = config.title;
      $('#catalog-note').textContent = config.note;
      $('#catalog-search').value = '';
      $('#catalog-search').placeholder = config.search;
      $('#catalog-search-label').textContent = config.search.replace('…', '');
      const sort = view === 'items' ? [['default', 'ตาม Tier'], ['place', 'อันดับเฉลี่ย'], ['top4', 'Top 4'], ['name', 'ชื่อ A–Z']]
        : view === 'augments' ? [['default', 'ตาม Tier'], ['name', 'ชื่อ A–Z']] : [['default', 'ตามราคา'], ['name', 'ชื่อ A–Z']];
      $('#catalog-sort').innerHTML = sort.map(([key, text]) => `<option value="${key}">${text}</option>`).join('');
      $('#catalog-source').innerHTML = '';
    }
    redraw();
    void loadView(view);
  }

  async function loadView(view, manual = false) {
    if (!view || requested.has(view)) return;
    if (!manual && data.get(view)?.expires > Date.now()) return;
    $('#catalog-refresh').disabled = true;
    const request = (async () => {
      if (!data.has(view)) {
        snapshot ??= context.getJson('/assets/catalog-snapshot.json').catch(() => ({}));
        const sources = (await snapshot)[view] ?? [];
        data.set(view, { sources, expires: 0 });
        redraw();
      }
      if (view === 'augments' && !augmentData) {
        augmentRequest ??= context.getJson('/assets/augments.json').then(result => {
          augmentData = { version: result.version, names: new Map() };
          for (const augment of Object.values(result.data)) {
            const key = spelling(augment.name);
            augmentData.names.set(key, [...(augmentData.names.get(key) ?? []), augment]);
          }
          redraw();
        }).catch(() => { augmentRequest = undefined; });
      }
      try {
        const response = await context.getJson(`/api/catalog?view=${view}`);
        data.set(view, { sources: response.sources, expires: Date.now() + 120000 });
        if (manual) context.announce(`เช็กข้อมูลแล้ว ${response.sources.filter(source => source.status === 'live').length} แหล่ง`);
      } catch {
        if (manual) context.announce('ยังดึงข้อมูลใหม่ไม่ได้ในตอนนี้');
      }
    })();
    requested.set(view, request);
    await request;
    requested.delete(view);
    redraw();
  }

  function mergeItems(sources) {
    const found = new Map();
    const nameToIds = new Map();
    for (const source of sources) for (const row of source.rows) {
      if (!row.id) continue;
      const id = context.normalize(row.id);
      const item = found.get(id) ?? { id, name: state().items[id]?.name ?? row.name, tags: {} };
      item.tags[source.source] = row;
      found.set(id, item);
      const key = spelling(row.name);
      if (!nameToIds.has(key)) nameToIds.set(key, new Set());
      nameToIds.get(key).add(id);
    }
    for (const source of sources) for (const row of source.rows) {
      if (row.id) continue;
      const key = spelling(row.name);
      const known = state().itemNames[context.keyName(row.name)];
      const ids = nameToIds.get(key) ?? [known?.id ? context.normalize(known.id) : `item-${key}`];
      for (const id of ids) {
        const item = found.get(id) ?? { id, name: row.name, tags: {} };
        item.tags[source.source] = row;
        found.set(id, item);
      }
    }
    return [...found.values()].map(item => {
      const metadata = item.tags.analytics;
      item.category = metadata?.category ?? (/emblem/i.test(item.name) ? 'emblem' : /radiant/i.test(item.name) || /radiant/i.test(item.id) ? 'radiant' : 'other');
      item.recipe = metadata?.recipe?.length ? metadata.recipe : item.tags.metabot?.recipe ?? [];
      return item;
    });
  }

  function mergeAugments(sources) {
    const reference = new Map();
    const found = [];
    for (const source of sources) for (const row of source.rows) if (row.rarity) {
      const key = spelling(row.name);
      const entry = { id: `${key}-${row.rarity}-${found.length}`, name: row.name, category: row.rarity, tags: { [source.source]: row } };
      reference.set(key, [...(reference.get(key) ?? []), entry]);
      found.push(entry);
    }
    for (const source of sources) for (const row of source.rows) if (!row.rarity) {
      const key = spelling(row.name);
      const exact = reference.get(key);
      if (exact?.length === 1) exact[0].tags[source.source] = row;
      else if (!exact?.length) found.push({ id: `${key}-unrated-${found.length}`, name: row.name, tags: { [source.source]: row } });
    }
    for (const row of found) {
      const candidates = augmentData?.names.get(spelling(row.name)) ?? [];
      const exact = candidates.filter(candidate => candidate.name === row.name);
      row.riot = candidates.length === 1 ? candidates[0] : exact.length === 1 ? exact[0] : null;
    }
    return found;
  }

  function mergeBis(sources) {
    const coach = sources.find(source => source.source === 'coach');
    const builds = new Map();
    for (const comp of context.getComps()) {
      if (coach?.set && comp.set !== coach.set) continue;
      const seen = new Set();
      for (const unit of context.previewFor(comp)?.lineup ?? []) {
        if ((unit.items?.length ?? 0) < 2) continue;
        const champion = context.resolveUnit(unit.id ?? unit.name);
        if (!champion.id) continue;
        const id = context.normalize(champion.id);
        if (seen.has(id)) continue;
        seen.add(id);
        const build = { comp, items: unit.items };
        builds.set(id, [...(builds.get(id) ?? []), build]);
      }
    }
    const found = new Map((coach?.rows ?? []).map(row => {
      const id = context.normalize(row.id);
      return [id, { ...row, id, category: String(row.cost), recommendations: builds.get(id) ?? [], tags: { coach: row } }];
    }));
    for (const [id, recommendations] of builds) if (!found.has(id)) {
      const champ = context.resolveUnit(id);
      found.set(id, { id, name: champ.name, cost: champ.cost, category: String(champ.cost), recommendations, items: [], tags: {} });
    }
    return [...found.values()];
  }

  function itemIcon(item) {
    const matched = state().items[item.id] ?? state().itemNames[context.keyName(item.name)];
    const src = matched?.image?.full && `https://ddragon.leagueoflegends.com/cdn/${state().itemVersion}/img/tft-item/${matched.image.full}`;
    return displayIcon(src, item.name);
  }

  function displayIcon(src, name) {
    const fallback = e(name.slice(0, 2).toUpperCase());
    return `<span class="catalog-icon" aria-hidden="true">${src ? `<img src="${e(src)}" alt="" width="46" height="46" loading="lazy" decoding="async" data-initials="${fallback}">` : fallback}</span>`;
  }

  function entityIcon(row) {
    if (current === 'items') return itemIcon(row);
    if (current === 'bis') return displayIcon(context.championArt(context.resolveUnit(row.id)), row.name);
    const src = row.riot?.image?.full && `https://ddragon.leagueoflegends.com/cdn/${augmentData.version}/img/tft-augment/${row.riot.image.full}`;
    return displayIcon(src, row.name);
  }

  const sourceBadge = (source, value) => `<span class="badge ${sourceClass[source.source] ?? ''}">${e(source.name)}${value ? ` · ${e(value)}` : ''}</span>`;
  const itemList = items => `<span class="item-list">${items.map(context.itemMarkup).join('')}</span>`;

  function rowCard(row, sources, sourceId) {
    const type = options[current].categories[row.category] ?? '';
    const tagList = sources.filter(source => row.tags[source.source] && (!sourceId || sourceId === source.source));
    const values = tagList.map(source => ({ source, metric: row.tags[source.source].tier || (row.tags[source.source].top4 ? `Top 4 ${row.tags[source.source].top4}` : '') }));
    const name = current === 'bis' ? state().planner?.champions[row.id]?.name ?? row.name : row.name;
    const primaryBuild = sourceId === 'comps' ? row.recommendations[0]?.items : row.items?.length ? row.items : row.recommendations?.[0]?.items;
    const status = current === 'bis' ? primaryBuild?.length ? itemList(primaryBuild) : '<span class="catalog-muted">ยังไม่มีชุดไอเทม</span>' : `<span class="catalog-tags">${values.filter(value => value.metric).map(value => sourceBadge(value.source, value.metric)).join('') || (row.recipe?.length ? `<span class="catalog-muted">${e(row.recipe.join(' + '))}</span>` : '')}</span>`;
    return `<button type="button" class="catalog-card" data-catalog-open="${e(row.id)}"><span class="catalog-card-head">${entityIcon(row)}<span><span class="catalog-name">${e(name)}</span>${type ? `<span class="catalog-class">${e(type)}</span>` : ''}</span></span>${status}</button>`;
  }

  function groupRows(filtered, sources, sourceId) {
    const order = $('#catalog-sort').value;
    const byName = (a, b) => a.name.localeCompare(b.name, 'en');
    if (order === 'name') return [['all', 'ทั้งหมด', filtered.sort(byName)]];
    if (order === 'place' || order === 'top4') {
      const source = sourceId || 'opgg';
      const stat = row => Number.parseFloat(row.tags[source]?.[order]);
      const sorter = order === 'place' ? (a, b) => stat(a) - stat(b) : (a, b) => stat(b) - stat(a);
      const ranked = filtered.filter(row => Number.isFinite(stat(row))).sort(sorter);
      const remaining = filtered.filter(row => !Number.isFinite(stat(row)));
      const label = sources.find(entry => entry.source === source)?.name;
      return [['stats', `${order === 'place' ? 'อันดับเฉลี่ย' : 'Top 4'}${label ? ` · ${label}` : ''}`, ranked], ['other', 'รายการอื่น', remaining]];
    }
    if (current === 'bis') return Object.entries(options.bis.categories).map(([cost, label]) => [cost, label, filtered.filter(row => row.category === cost).sort(byName)]);
    const rankSource = sourceId || (current === 'items' ? 'metabot' : 'analytics');
    const tier = row => row.tags[rankSource]?.tier;
    if (!filtered.some(tier)) return [['all', 'ทั้งหมด', filtered]];
    return [...ranks.map(rank => [rank, `${rank} Tier`, filtered.filter(row => tier(row) === rank)]), ['other', 'รายการอื่น', filtered.filter(row => !tier(row))]];
  }

  function redraw() {
    if (!isActive()) return;
    const loaded = data.get(current);
    const knownSources = loaded?.sources ?? [];
    const latest = Math.max(...knownSources.map(source => Number(source.set) || 0));
    const sources = knownSources.filter(source => Number(source.set) === latest);
    const prior = $('#catalog-source').value;
    $('#catalog-source').innerHTML = '<option value="">ทุกแหล่งข้อมูล</option>' + sources.map(source => `<option value="${source.source}">${e(source.name)}</option>`).join('') + (current === 'bis' ? '<option value="comps">ตามคอมป์</option>' : '');
    $('#catalog-source').value = [...$('#catalog-source').options].some(option => option.value === prior) ? prior : '';
    const source = $('#catalog-source').value;
    const query = spelling($('#catalog-search').value);
    rows = current === 'items' ? mergeItems(sources) : current === 'augments' ? mergeAugments(sources) : mergeBis(sources);
    const categories = Object.entries(options[current].categories).filter(([id]) => rows.some(row => row.category === id));
    if (selectedCategory && !categories.some(([id]) => id === selectedCategory)) selectedCategory = '';
    $('#catalog-categories').innerHTML = [['', 'ทั้งหมด'], ...categories].map(([id, name]) => `<button type="button" class="tier-filter" data-catalog-category="${id}" aria-pressed="${selectedCategory === id}">${e(name)}</button>`).join('');
    const filtered = rows.filter(row => {
      if (selectedCategory && row.category !== selectedCategory) return false;
      if (source && (source === 'comps' ? !row.recommendations?.length : !row.tags[source])) return false;
      if (!query) return true;
      const recommended = source === 'coach' ? [] : row.recommendations?.flatMap(build => build.items) ?? [];
      const items = source === 'comps' ? recommended : [...row.items ?? [], ...recommended];
      const itemNames = items.map(item => item.name ?? state().items[context.normalize(item.id)]?.name);
      return [row.name, row.riot?.description, ...(row.recipe ?? []), ...itemNames].some(value => spelling(value).includes(query));
    });
    $('#catalog-count').textContent = loaded ? `${filtered.length} ${options[current].label}` : '';
    const rankedBy = current === 'items' ? 'MetaBot' : 'TFT Analytics';
    $('#catalog-note').textContent = `${options[current].note}${current !== 'bis' && !source && $('#catalog-sort').value === 'default' ? ` · จัดกลุ่มตาม ${rankedBy}` : ''}`;
    $('#catalog-refresh').disabled = requested.has(current);
    $('#catalog-content').setAttribute('aria-busy', String(!loaded));
    $('#catalog-content').innerHTML = filtered.length ? groupRows(filtered, sources, source).filter(([, , group]) => group.length).map(([id, title, group]) => {
      const visible = expanded.has(id) ? group : group.slice(0, pageSize);
      return `<section class="catalog-group tier-${ranks.includes(id) ? id : 'neutral'}" data-catalog-group="${e(id)}"><header class="catalog-group-head"><h3>${e(title)}</h3><span>${group.length}</span></header><div class="catalog-grid">${visible.map(row => rowCard(row, sources, source)).join('')}</div>${visible.length < group.length ? `<button class="button quiet more" type="button" data-catalog-more="${e(id)}">ดูเพิ่มอีก ${group.length - visible.length} รายการ</button>` : ''}</section>`;
    }).join('') : `<p class="empty">${loaded ? 'ไม่พบรายการที่ตรงกับตัวกรอง' : 'กำลังโหลดข้อมูล…'}</p>`;
    $('#catalog-source-details').innerHTML = knownSources.map(entry => {
      const stat = entry.status === 'live' ? 'ดึงข้อมูลล่าสุดแล้ว' : entry.status === 'cached' ? 'ใช้ข้อมูลที่บันทึกไว้' : 'ยังดึงข้อมูลไม่ได้';
      const checked = Date.parse(entry.checkedAt);
      return `<p><a href="${e(entry.url)}" target="_blank" rel="noopener noreferrer">${e(entry.name)}</a> · ${entry.set ? `Set ${e(entry.set)} · ` : ''}${entry.patch ? `Patch ${e(entry.patch)} · ` : ''}${stat}${Number.isFinite(checked) ? ` · ${e(context.checkedDate.format(checked))} เวลาไทย` : ''}</p>`;
    }).join('') + (current === 'bis' ? '<p>ชุดตามคอมป์มาจากไอเทมที่แหล่งข้อมูลระบุไว้ในหน้าคอมป์</p>' : '');
  }

  function showRow(id) {
    const row = rows.find(item => item.id === id);
    if (!row) return;
    const tags = (data.get(current)?.sources ?? []).filter(source => row.tags[source.source]);
    const tagRows = tags.map(source => {
      const item = row.tags[source.source];
      const stats = [item.tier && `${item.tier} Tier`, item.place && `อันดับเฉลี่ย ${item.place}`, item.top4 && `Top 4 ${item.top4}`, item.win && `ชนะ ${item.win}`, item.games && `${item.games} เกม`].filter(Boolean);
      return `<div class="catalog-detail-row"><strong>${e(source.name)}</strong><span>${e(stats.join(' · ') || 'สูตรผสมและประเภท')}${source.patch ? ` · Patch ${e(source.patch)}` : ''}</span></div>`;
    }).join('');
    const recipe = row.recipe?.length ? `<h3 class="dialog-label">สูตรผสม</h3>${itemList(row.recipe.map(name => ({ name })))}` : '';
    const description = row.riot?.description ? `<p class="catalog-description">${e(row.riot.description.replace(/<[^>]+>/g, ' '))}</p>` : '';
    const build = row.items?.length ? `<h3 class="dialog-label">ชุดไอเทมจาก TFTCoach</h3>${itemList(row.items)}` : '';
    const related = row.recommendations?.length ? `<h3 class="dialog-label">ชุดไอเทมตามคอมป์</h3><div class="catalog-builds">${row.recommendations.map(({ comp, items }) => `<div class="catalog-build"><div><strong>${e(comp.name)}</strong><span>${e(context.sourceName(comp))}${comp.patch ? ` · Patch ${e(comp.patch)}` : ''}</span>${itemList(items)}</div><button type="button" class="button quiet" data-comp-from-catalog="${e(comp.id)}">เปิดคอมป์</button></div>`).join('')}</div>` : '';
    const detail = current === 'bis' ? build + related : recipe + description + `<div class="catalog-detail-sources">${tagRows}</div>`;
    const name = current === 'bis' ? state().planner?.champions[row.id]?.name ?? row.name : row.name;
    $('#catalog-modal-content').innerHTML = `<div class="dialog-header"><div class="catalog-modal-heading">${entityIcon(row)}<h2 id="catalog-modal-title">${e(name)}</h2></div><button type="button" class="icon-button" data-close-catalog aria-label="ปิด"><i class="icon icon-close" aria-hidden="true"></i></button></div>${detail || '<p class="catalog-muted">ยังไม่มีข้อมูลเพิ่มเติม</p>'}`;
    $('#catalog-modal').showModal();
  }

  return { setup, open, redraw };
})();
