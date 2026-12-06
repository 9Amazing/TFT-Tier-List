'use strict';

const $ = (query) => document.querySelector(query);
const tiers = ['S', 'A', 'B', 'C', 'D', 'X'];
const tierNames = { S: 'S Tier', A: 'A Tier', B: 'B Tier', C: 'C Tier', D: 'D Tier', X: 'Situational' };
const viewNames = ['meta', 'items', 'augments', 'bis', 'mine', 'sources'];
const catalogViews = new Set(['items', 'augments', 'bis']);
const storageKey = 'comp-lab-preferences-v1';
const pageSize = 6;
const state = { feed: { sources: [] }, catalog: {}, items: {}, itemNames: {}, itemVersion: '', planner: null, version: '', view: 'meta', tier: '', expanded: new Set(), notes: readNotes() };
const previews = new Map();
const detailCache = new Map();
let openDetail;
let toastTimeout;
let requestPending;
let feedLoaded = false;

function readNotes() {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey));
    if (stored && Array.isArray(stored.custom) && stored.pinned && typeof stored.pinned === 'object') return stored;
  } catch { /* Start with an empty list if storage is inaccessible. */ }
  return { pinned: {}, custom: [] };
}

function persistNotes() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(state.notes));
    return true;
  } catch {
    announce('บันทึกไว้ในหน้านี้ชั่วคราว เบราว์เซอร์ไม่อนุญาตให้เก็บข้อมูล');
    return false;
  }
}

function announce(message) {
  clearTimeout(toastTimeout);
  $('#toast').textContent = message;
  toastTimeout = setTimeout(() => { $('#toast').textContent = ''; }, 3600);
}

const escape = (value = '') => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const normalize = (value = '') => String(value ?? '').toLowerCase().trim();
const keyName = (value) => normalize(value).replace(/[^a-z0-9\u0e00-\u0e7f]/g, '');
const sourceName = (comp) => state.feed.sources.find(source => source.source === comp.source)?.name ?? (comp.source === 'personal' ? 'คอมป์ของฉัน' : comp.source);
const liveComps = () => state.feed.sources.flatMap(source => source.comps);
const allComps = () => [...new Map([...Object.values(state.notes.pinned), ...liveComps(), ...state.notes.custom].map(comp => [comp.id, comp])).values()];
const activeComp = (id) => allComps().find(comp => comp.id === id);
const unitByName = (name) => Object.values(state.catalog).find(champ => keyName(champ.name) === keyName(name));

function resolveUnit(key) {
  const champ = state.catalog[normalize(key)] ?? unitByName(key);
  if (champ) return champ;
  const name = /^DA_/i.test(key) ? key.replace(/^DA_(?:\d+_)?/i, '').replace(/\d+.*$/, '').replace(/_/g, ' ') : key;
  return { name };
}

function unitsFor(comp) {
  const preview = previewFor(comp);
  const units = (comp.isLineup ? comp.units : preview?.lineup.map(unit => unit.id ?? unit.name) ?? comp.units).map(resolveUnit);
  const carry = comp.carry ? resolveUnit(comp.carry) : comp.carryName ? resolveUnit(comp.carryName) : units[0];
  if (carry && !units.length) units.push(carry);
  return { units, carry };
}

function previewFor(comp) {
  const seed = previews.get(comp.id);
  return comp.detail ?? (seed?.set === comp.set && seed?.patch === comp.patch ? seed.detail : null);
}

function championArt(champ, splash = false) {
  return champ?.image ? `https://ddragon.leagueoflegends.com/cdn/${state.version}/img/tft-champion/${splash ? champ.image.full : champ.image.icon}` : '';
}

function portrait(unit) {
  const initials = escape(unit.name.slice(0, 2).toUpperCase());
  const src = championArt(unit);
  return `<span class="unit cost-${Number(unit.cost) || 0}" title="${escape(unit.name)}"${src ? '' : ` aria-label="${escape(unit.name)}"`}>${src ? `<img src="${escape(src)}" alt="${escape(unit.name)}" width="34" height="34" loading="lazy" decoding="async" data-initials="${initials}">` : initials}</span>`;
}

function cardsFor(list) {
  return list.map(comp => {
    const { units, carry } = unitsFor(comp);
    const cardArt = championArt(carry);
    const saved = Object.hasOwn(state.notes.pinned, comp.id);
    const chart = comp.stats?.top4 ? `Top 4 ${comp.stats.top4}` : comp.style;
    return `<article class="comp-card">
      ${cardArt ? `<img class="card-art" src="${escape(cardArt)}" alt="" loading="lazy" decoding="async">` : ''}
      <button class="comp-open" type="button" data-open="${escape(comp.id)}">
        <div class="comp-name">${escape(comp.name)}</div>
        <div class="comp-meta"><span class="badge source-${escape(comp.source)}">${escape(sourceName(comp))}</span>${chart ? `<span class="badge">${escape(chart)}</span>` : ''}</div>
        <div class="card-footer"><div class="portraits">${units.slice(0, 5).map(portrait).join('')}${units.length > 5 ? `<span class="unit-count">+${units.length - 5}</span>` : ''}</div><span class="card-patch">${comp.patch ? `PATCH ${escape(comp.patch)}` : ''}</span></div>
      </button>
      ${comp.source !== 'personal' ? `<button type="button" class="save-button" data-pin="${escape(comp.id)}" aria-label="บันทึก ${escape(comp.name)}" aria-pressed="${saved}"><i class="icon icon-bookmark" aria-hidden="true"></i></button>` : ''}
    </article>`;
  }).join('');
}

function interleaveBySource(comps) {
  const buckets = new Map();
  for (const comp of comps) {
    if (!buckets.has(comp.source)) buckets.set(comp.source, []);
    buckets.get(comp.source).push(comp);
  }
  const groups = [...buckets.values()];
  const ordered = [];
  for (let index = 0; ordered.length < comps.length; index += 1) {
    for (const group of groups) if (group[index]) ordered.push(group[index]);
  }
  return ordered;
}

function filteredComps() {
  const query = keyName($('#search').value);
  const setSource = $('#source').value;
  const style = $('#style').value;
  const comps = state.view === 'mine' ? allComps().filter(comp => comp.source === 'personal' || Object.hasOwn(state.notes.pinned, comp.id)) : liveComps();
  return comps.filter(comp => {
    if (state.view === 'meta' && setSource && comp.source !== setSource) return false;
    if (style && comp.style !== style) return false;
    if (!query) return true;
    const { units, carry } = unitsFor(comp);
    return [comp.name, comp.style, carry?.name, ...units.map(unit => unit.name)].some(value => keyName(value).includes(query));
  });
}

function renderBoard() {
  const candidates = filteredComps();
  const matches = state.tier ? candidates.filter(comp => comp.tier === state.tier) : candidates;
  $('#tier-filters').innerHTML = [['', 'ทั้งหมด'], ...tiers.filter(tier => tier === state.tier || candidates.some(comp => comp.tier === tier)).map(tier => [tier, tier])].map(([value, label]) => `<button class="tier-filter" type="button" data-tier="${value}" aria-pressed="${state.tier === value}">${label}</button>`).join('');
  const list = $('#comp-list');
  list.setAttribute('aria-busy', String(!feedLoaded && state.view === 'meta'));
  $('#results').textContent = feedLoaded || state.view === 'mine' ? `${matches.length} คอมป์` : '';
  if (!matches.length) {
    const mineEmpty = state.view === 'mine' && !state.notes.custom.length && !Object.keys(state.notes.pinned).length;
    const message = mineEmpty ? 'บันทึกคอมป์จาก Tier List หรือเพิ่มคอมป์ของคุณเอง' : feedLoaded ? 'ไม่พบคอมป์ที่ตรงกับตัวกรอง' : 'กำลังโหลดคอมป์…';
    list.innerHTML = `<div class="empty"><p>${message}</p>${mineEmpty ? '<button class="button accent" type="button" data-add>เพิ่มคอมป์</button>' : feedLoaded ? '<button class="button quiet" type="button" data-clear>ล้างตัวกรอง</button>' : ''}</div>`;
    return;
  }
  list.innerHTML = tiers.map(tier => {
    const comps = matches.filter(comp => comp.tier === tier);
    if (!comps.length) return '';
    const ordered = state.view === 'meta' ? interleaveBySource(comps) : comps;
    const shown = state.expanded.has(tier) ? ordered : ordered.slice(0, pageSize);
    return `<section class="tier-section tier-${tier}" aria-labelledby="heading-${tier}"><header class="tier-header"><span class="tier-letter" aria-hidden="true">${tier}</span><h3 id="heading-${tier}">${tierNames[tier]}</h3><span class="tier-count">${comps.length}</span></header><div class="card-grid">${cardsFor(shown)}</div>${shown.length < ordered.length ? `<button type="button" class="button quiet more" data-more="${tier}">ดูเพิ่มอีก ${ordered.length - shown.length} คอมป์</button>` : ''}</section>`;
  }).join('');
}

const checkedDate = new Intl.DateTimeFormat('th-TH-u-ca-gregory', { timeZone: 'Asia/Bangkok', dateStyle: 'medium', timeStyle: 'short' });

function renderSources() {
  $('#source-list').innerHTML = state.feed.sources.map(source => {
    const status = source.status === 'live' ? 'ดึงข้อมูลล่าสุดแล้ว' : source.status === 'cached' ? 'ใช้ข้อมูลที่บันทึกไว้' : 'ยังดึงข้อมูลไม่ได้';
    const checkedAt = Date.parse(source.checkedAt);
    return `<article class="source-card"><h3>${escape(source.name)}</h3><p class="status-${escape(source.status)}">${status}</p>
      ${source.patch ? `<p>Set ${escape(source.set)} · Patch ${escape(source.patch)} · ${source.comps.length} คอมป์</p>` : ''}
      ${Number.isFinite(checkedAt) ? `<p>ตรวจเมื่อ ${escape(checkedDate.format(checkedAt))} (เวลาไทย)</p>` : ''}
      <a class="button quiet" href="${escape(source.url)}" target="_blank" rel="noopener noreferrer">เปิดแหล่งข้อมูล</a></article>`;
  }).join('') || '<p class="empty">กำลังโหลดแหล่งข้อมูล…</p>';
}

function renderFeed() {
  const priorSource = $('#source').value;
  $('#source').innerHTML = '<option value="">ทุกแหล่งข้อมูล</option>' + state.feed.sources.map(source => `<option value="${escape(source.source)}">${escape(source.name)}</option>`).join('');
  $('#source').value = state.feed.sources.some(source => source.source === priorSource) ? priorSource : '';
  const set = Math.max(...state.feed.sources.map(source => Number(source.set) || 0));
  if (set > 0) {
    $('#set-label').textContent = `SET ${set}`;
    $('#set-name').textContent = set === 19 ? 'PRISMATIC TOUR' : 'TEAMFIGHT TACTICS';
  }
  renderBoard();
  renderSources();
  CompCatalog.redraw();
}

async function getJson(path) {
  const response = await fetch(path, { signal: AbortSignal.timeout(9500) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

function applyFeed(feed) {
  if (!Array.isArray(feed.sources) || !feed.sources.length) throw new Error('Missing sources');
  state.feed = feed;
  feedLoaded = true;
  renderFeed();
}

async function updateFeed(manual = false) {
  if (requestPending) return requestPending;
  const controls = [$('#refresh'), $('[data-refresh-sources]')];
  controls.forEach(button => { button.disabled = true; });
  requestPending = getJson('/api/meta').then(applyFeed).then(() => {
    const total = state.feed.sources.filter(source => source.status === 'live').length;
    if (manual) announce(total ? `ตรวจข้อมูลได้ ${total} จาก ${state.feed.sources.length} แหล่ง` : 'ตอนนี้ยังใช้ข้อมูลที่บันทึกไว้');
  }).catch(() => {
    if (manual) announce('เช็กอัปเดตไม่ได้ในตอนนี้');
  }).finally(() => {
    feedLoaded = true;
    controls.forEach(button => { button.disabled = false; });
    requestPending = undefined;
    renderBoard();
  });
  return requestPending;
}

function clearFilters() {
  $('#search').value = '';
  $('#style').value = '';
  $('#source').value = '';
  state.tier = '';
  state.expanded.clear();
}

function setView() {
  const urlView = location.hash.slice(1);
  state.view = viewNames.includes(urlView) ? urlView : 'meta';
  const catalog = catalogViews.has(state.view);
  clearFilters();
  for (const link of document.querySelectorAll('.nav [data-view]')) {
    if (link.dataset.view === state.view || (catalog && link.dataset.view === 'meta')) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  for (const link of document.querySelectorAll('[data-meta-tab]')) {
    if (link.dataset.metaTab === state.view) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  $('#board').hidden = state.view === 'sources' || catalog;
  $('#source-panel').hidden = state.view !== 'sources';
  $('#catalog-panel').hidden = !catalog;
  const [heading, accent, text] = {
    items: ['ITEMS', 'TIER LIST', 'เทียบอันดับไอเทม สถิติ และสูตรผสมของ Set ปัจจุบัน'],
    augments: ['AUGMENTS', 'TIER LIST', 'ค้นหาเอฟเฟกต์และเทียบ Tier ของ Silver, Gold และ Prismatic'],
    bis: ['BEST IN SLOT', 'CHAMPION BUILDS', 'เลือกแชมเปี้ยนเพื่อดูไอเทมแนะนำและชุดที่ใช้ในแต่ละคอมป์'],
  }[state.view] ?? ['TFT COMP', 'TIER LIST', 'เทียบคอมป์จากหลายแหล่ง แล้วเก็บทีมโปรดไว้ในลิสต์ของคุณ'];
  $('#hero-heading').innerHTML = `${heading}<br><span>${accent}</span>`;
  document.title = `Comp Lab — ${{ items: 'Items Tier List', augments: 'Augments Tier List', bis: 'Best in Slot', mine: 'คอมป์ของฉัน', sources: 'แหล่งข้อมูล' }[state.view] ?? 'TFT Comp Tier List'}`;
  $('#hero-description').textContent = text;
  $('#page-hero').classList.toggle('hero-compact', catalog);
  $('#source-field').hidden = state.view !== 'meta';
  $('#refresh').hidden = state.view !== 'meta';
  $('#board-title').textContent = state.view === 'mine' ? 'คอมป์ของฉัน' : 'สำรวจคอมป์';
  $('#board-note').textContent = state.view === 'mine' ? 'รายการที่บันทึกและคอมป์ที่คุณสร้างในเบราว์เซอร์นี้' : 'อันดับ Tier ตามแต่ละแหล่งข้อมูล';
  renderBoard();
  renderSources();
  if (catalog) CompCatalog.open(state.view);
  else if (feedLoaded && state.view !== 'meta') (state.view === 'sources' ? $('#source-panel') : $('#board')).scrollIntoView({ block: 'start' });
}

function champFor(unit) {
  const champion = resolveUnit(unit.id ?? unit.name);
  const variant = state.planner?.champions[normalize(unit.id)]?.name;
  return { ...champion, name: variant ?? unit.name ?? champion.name };
}

function itemMarkup(item) {
  const matched = (item.id && state.items[normalize(item.id)]) ?? state.itemNames[keyName(item.name)];
  const name = matched?.name ?? item.name ?? item.id?.replace(/^DA_/, '').replace(/_+/g, ' ') ?? '';
  const src = matched?.image?.full && `https://ddragon.leagueoflegends.com/cdn/${state.itemVersion}/img/tft-item/${matched.image.full}`;
  return `<span class="item-tag" title="${escape(name)}">${src ? `<img src="${escape(src)}" alt="" width="20" height="20" loading="lazy" decoding="async">` : ''}<span>${escape(name)}</span></span>`;
}

function renderLineup(lineup) {
  return `<div class="lineup-grid">${lineup.map(unit => {
    const champ = champFor(unit);
    return `<div class="lineup-unit">${portrait(champ)}<div><div class="lineup-name">${escape(champ.name)} ${unit.stars ? `<span class="unit-stars" aria-label="${unit.stars} ดาว">${'★'.repeat(unit.stars)}</span>` : ''}</div>${unit.items?.length ? `<div class="item-list">${unit.items.map(itemMarkup).join('')}</div>` : ''}</div></div>`;
  }).join('')}</div>`;
}

function renderPositioning(detail) {
  const positions = new Map(detail.lineup.filter(unit => Number.isInteger(unit.position)).map(unit => [unit.position, unit]));
  if (!positions.size) return '';
  const board = Array.from({ length: 28 }, (_, i) => {
    const unit = positions.get(i);
    if (!unit) return '<span class="board-cell" aria-hidden="true"></span>';
    const champ = champFor(unit);
    return `<span class="board-cell occupied" title="${escape(champ.name)}">${portrait(champ)}<span class="cell-name">${escape(champ.name)}</span></span>`;
  }).join('');
  return `<h3 class="dialog-label">${detail.approximate ? 'ตัวอย่างตำแหน่งโดยประมาณ' : 'ตำแหน่งทีม'}</h3><div class="placement-board" aria-label="ตำแหน่งแชมเปี้ยนบนกระดาน"><span class="board-edge">แนวหน้า</span><div class="board-grid">${board}</div><span class="board-edge">แนวหลัง</span></div>`;
}

function copyOptions(detail) {
  const mapping = state.planner;
  const set = detail.comp.set ?? state.planner?.set.replace('TFTSet', '');
  if (!mapping || mapping.set !== `TFTSet${set}`) return { message: 'ยังไม่มีรหัสแชมเปี้ยนของ Set นี้' };
  const pairs = detail.lineup.map(unit => [TeamPlanner.resolveChampion(unit.id ?? unit.name, mapping), champFor(unit).name]);
  const missing = [...new Set(pairs.filter(([id]) => !id).map(([, name]) => name))];
  const mapped = new Map(pairs.filter(([id]) => id));
  if (missing.length) return { message: `ยังสร้างโค้ดทีมนี้ไม่ได้ เพราะไม่มีรหัสที่ตรงกับ ${missing.join(', ')}` };
  if (!mapped.size) return { message: 'ต้องมีรายชื่อแชมเปี้ยนก่อนจึงจะสร้างโค้ดได้' };
  if (mapped.size <= 10) return { code: TeamPlanner.encodeTeam([...mapped.keys()], mapping), mapped };
  if (!detail.selected) {
    const carry = detail.comp.carry ?? detail.comp.carryName;
    const primary = carry && TeamPlanner.resolveChampion(carry, mapping);
    detail.selected = new Set([...new Set([primary, ...mapped.keys()].filter(Boolean))].slice(0, 10));
  }
  const selected = [...detail.selected].filter(id => mapped.has(id));
  return { code: TeamPlanner.encodeTeam(selected, mapping), mapped, selected };
}

function renderExport(detail) {
  if (!detail.lineup.length) return '';
  const { message, code, mapped, selected } = copyOptions(detail);
  if (message) return `<div class="export-panel"><p>${escape(message)}</p></div>`;
  const chosen = selected ? new Set(selected) : null;
  return `<section class="export-panel" aria-label="คัดลอก Team Planner">
    <div class="export-head"><div><h3>Team Planner · ${escape(state.planner.set.replace('TFTSet', 'Set '))}</h3><p>คัดลอกแล้ววางใน Team Planner ในเกม โค้ดใส่ได้เฉพาะแชมเปี้ยน</p></div><button type="button" class="button accent" data-copy-team${code ? '' : ' disabled'}>คัดลอกโค้ดทีม</button></div>
    ${chosen ? `<div class="export-choice"><p>ทีมนี้มี ${mapped.size} ตัว เลือกได้สูงสุด 10 ตัว <span id="selected-count">เลือกแล้ว ${chosen.size} / 10</span></p><div>${[...mapped].map(([id, name]) => `<label><input type="checkbox" value="${escape(id)}" data-planner-unit ${chosen.has(id) ? 'checked' : chosen.size >= 10 ? 'disabled' : ''}>${escape(name)}</label>`).join('')}</div></div>` : ''}
    <input class="team-code" id="team-code" aria-label="โค้ด Team Planner" value="${escape(code ?? '')}" readonly spellcheck="false" autocomplete="off">
  </section>`;
}

function updateExportSelection(target) {
  if (!openDetail || !target.hasAttribute('data-planner-unit')) return;
  if (target.checked) openDetail.selected.add(target.value);
  else openDetail.selected.delete(target.value);
  const { code, selected } = copyOptions(openDetail);
  $('#team-code').value = code ?? '';
  $('[data-copy-team]').disabled = !code;
  $('#selected-count').textContent = `เลือกแล้ว ${selected.length} / 10`;
  for (const option of document.querySelectorAll('[data-planner-unit]')) option.disabled = !option.checked && selected.length >= 10;
}

function drawDetails(detail) {
  const { comp, lineup } = detail;
  const external = comp.source !== 'personal';
  const extra = [comp.style, comp.patch ? `Patch ${comp.patch}` : '', comp.stats?.placement ? `อันดับเฉลี่ย ${comp.stats.placement}` : '', comp.stats?.top4 ? `Top 4 ${comp.stats.top4}` : ''].filter(Boolean);
  const carry = comp.carry ?? comp.carryName;
  $('#detail-content').innerHTML = `<div class="dialog-header"><h2 id="detail-title">${escape(comp.name)}</h2><button type="button" class="icon-button" data-close="details" aria-label="ปิด"><i class="icon icon-close" aria-hidden="true"></i></button></div>
    <div class="dialog-meta"><span class="badge">${escape(tierNames[comp.tier])}</span><span class="badge source-${escape(comp.source)}">${escape(sourceName(comp))}</span>${extra.map(value => `<span class="badge">${escape(value)}</span>`).join('')}</div>
    ${renderExport(detail)}
    ${detail.loading && !lineup.length ? '<p class="dialog-label" role="status">กำลังโหลดรายชื่อทีม…</p>' : ''}
    ${detail.failed && !lineup.length ? '<p class="dialog-label" role="status">ยังโหลดรายชื่อทีมไม่ได้</p><button class="button quiet" type="button" data-retry-detail>ลองโหลดอีกครั้ง</button>' : ''}
    ${carry && external ? `<p class="dialog-label">ตัวหลัก · ${escape(champFor({ id: carry }).name)}</p>` : ''}
    ${detail.traits?.length ? `<div class="dialog-meta trait-list">${detail.traits.map(trait => `<span class="badge">${escape(trait)}</span>`).join('')}</div>` : ''}
    ${renderPositioning(detail)}
    ${lineup.length ? `<h3 class="dialog-label">แชมเปี้ยนและไอเทม</h3>${renderLineup(lineup)}` : ''}
    ${detail.early?.length ? `<details class="early-lineup"><summary>ทีมช่วงต้นเกม</summary>${renderLineup(detail.early)}</details>` : ''}
    ${detail.cached ? '<p class="dialog-label">กำลังแสดงรายชื่อทีมที่บันทึกไว้</p>' : ''}
    ${comp.note ? `<h3 class="dialog-label">โน้ต</h3><p class="detail-note">${escape(comp.note)}</p>` : ''}
    <div class="dialog-actions">${external ? `<button type="button" class="button quiet" data-pin="${escape(comp.id)}">${Object.hasOwn(state.notes.pinned, comp.id) ? 'นำออกจากลิสต์' : 'บันทึกคอมป์'}</button>` : `<button type="button" class="button quiet" data-edit="${escape(comp.id)}">แก้ไขคอมป์</button>`}</div>`;
}

function showDetails(comp) {
  const preview = previewFor(comp);
  const cached = detailCache.get(comp.id);
  const personal = comp.source === 'personal';
  const lineup = personal ? comp.units.map(name => ({ name, items: [] })) : preview?.lineup ?? (comp.isLineup ? comp.units.map(id => ({ id, items: [] })) : []);
  const cacheValid = cached?.patch === comp.patch && cached?.expires > Date.now();
  openDetail = { comp, ...preview, lineup, ...(cacheValid && cached.data) };
  if (!cacheValid && ['analytics', 'coach'].includes(comp.source)) loadDetail(openDetail);
  else drawDetails(openDetail);
  if (!$('#details').open) $('#details').showModal();
}

async function loadDetail(detail) {
  const { comp } = detail;
  detail.loading = true;
  detail.failed = false;
  drawDetails(detail);
  try {
    const params = new URLSearchParams({ source: comp.source, path: new URL(comp.url).pathname });
    const data = await getJson(`/api/comp?${params}`);
    if (!data.lineup?.length) throw new Error('Empty lineup');
    detailCache.set(comp.id, { data, patch: comp.patch, expires: Date.now() + (data.cached ? 2 : 15) * 60000 });
    Object.assign(detail, data);
  } catch {
    detail.failed = true;
    detail.cached = !!detail.lineup.length;
  } finally {
    detail.loading = false;
    if (openDetail === detail && $('#details').open) {
      const active = document.activeElement;
      if (active?.id === 'team-code' || active?.hasAttribute('data-copy-team') || active?.hasAttribute('data-planner-unit')) return;
      drawDetails(detail);
      if (active?.matches('[data-close="details"]')) $('#details [data-close="details"]').focus({ preventScroll: true });
    }
  }
}

async function copyCode() {
  const input = $('#team-code');
  if (!input?.value) return;
  try {
    await navigator.clipboard.writeText(input.value);
    $('[data-copy-team]').textContent = 'คัดลอกแล้ว';
    announce('คัดลอกแล้ว เปิด Team Planner ในเกมแล้ววางโค้ดได้เลย');
  } catch {
    input.focus();
    input.select();
    announce('เลือกโค้ดให้แล้ว กดคัดลอกเพื่อเอาไปวางในเกม');
  }
}

function openEditor(comp) {
  const form = $('#editor-form');
  form.reset();
  form.dataset.id = comp?.id ?? '';
  $('#editor-title').textContent = comp ? 'แก้ไขคอมป์' : 'เพิ่มคอมป์';
  $('#form-message').hidden = true;
  $('#remove').hidden = !comp;
  $('#remove').textContent = 'ลบคอมป์';
  if (comp) {
    form.elements.name.value = comp.name;
    form.elements.tier.value = comp.tier;
    form.elements.style.value = comp.style ?? '';
    form.elements.units.value = comp.units.join(', ');
    form.elements.note.value = comp.note ?? '';
  }
  if ($('#details').open) $('#details').close();
  $('#editor').showModal();
}

$('#editor-form').addEventListener('submit', event => {
  event.preventDefault();
  const form = event.currentTarget;
  const values = new FormData(form);
  const name = values.get('name').trim();
  if (!name) {
    $('#form-message').textContent = 'ใส่ชื่อคอมป์ก่อนบันทึก';
    $('#form-message').hidden = false;
    form.elements.name.focus();
    return;
  }
  const set = state.notes.custom.find(comp => comp.id === form.dataset.id)?.set ?? state.feed.sources.find(source => source.set)?.set ?? '19';
  const entry = { id: form.dataset.id || `personal:${crypto.randomUUID()}`, source: 'personal', name, set,
    tier: values.get('tier'), style: values.get('style') || null, units: [...new Set(values.get('units').split(/[,，]/).map(unit => unit.trim()).filter(Boolean))],
    note: values.get('note').trim(), isLineup: true };
  state.notes.custom = [entry, ...state.notes.custom.filter(comp => comp.id !== entry.id)];
  if (persistNotes()) announce('บันทึกคอมป์แล้ว');
  $('#editor').close();
  if (state.view !== 'mine') location.hash = 'mine';
  else { clearFilters(); renderBoard(); }
});

$('#remove').addEventListener('click', event => {
  const button = event.currentTarget;
  if (button.textContent !== 'ยืนยันลบ') { button.textContent = 'ยืนยันลบ'; return; }
  const id = $('#editor-form').dataset.id;
  state.notes.custom = state.notes.custom.filter(comp => comp.id !== id);
  if (persistNotes()) announce('ลบคอมป์แล้ว');
  $('#editor').close();
  renderBoard();
});

document.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  const { tier, more, add, close, open, pin, edit, clear } = button.dataset;
  if (tier !== undefined) {
    state.tier = tier;
    state.expanded.clear();
    renderBoard();
    [...document.querySelectorAll('[data-tier]')].find(control => control.dataset.tier === tier)?.focus();
  }
  if (more) {
    state.expanded.add(more);
    renderBoard();
    $(`.tier-${more} .comp-card:nth-child(${pageSize + 1}) [data-open]`)?.focus({ preventScroll: true });
  }
  if (add !== undefined) openEditor();
  if (close) document.getElementById(close).close();
  if (clear !== undefined) { clearFilters(); renderBoard(); $('#search').focus(); }
  if (edit && activeComp(edit)) openEditor(activeComp(edit));
  if (open && activeComp(open)) showDetails(activeComp(open));
  if (button.hasAttribute('data-copy-team')) void copyCode();
  if (button.hasAttribute('data-retry-detail') && openDetail) void loadDetail(openDetail);
  if (pin) {
    const comp = activeComp(pin);
    if (!comp) return;
    const saved = Object.hasOwn(state.notes.pinned, pin);
    if (saved) delete state.notes.pinned[pin];
    else state.notes.pinned[pin] = comp;
    if (persistNotes()) announce(saved ? 'นำคอมป์ออกจากลิสต์แล้ว' : 'บันทึกในคอมป์ของฉันแล้ว');
    renderBoard();
    if ($('#details').open) {
      drawDetails(openDetail);
      $('#details [data-pin]').focus();
    } else {
      ([...document.querySelectorAll('[data-pin]')].find(control => control.dataset.pin === pin) ?? $('#search')).focus({ preventScroll: true });
    }
  }
  if (button.id === 'refresh' || button.hasAttribute('data-refresh-sources')) updateFeed(true);
});

$('#details').addEventListener('change', event => updateExportSelection(event.target));
$('#details').addEventListener('close', () => { openDetail = null; });

window.addEventListener('hashchange', setView);
for (const input of [$('#search'), $('#style'), $('#source')]) input.addEventListener('input', () => { state.expanded.clear(); renderBoard(); });
document.addEventListener('keydown', event => {
  if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey && !event.target.closest('input, textarea, select, dialog, [contenteditable]') && state.view !== 'sources') {
    event.preventDefault();
    $(catalogViews.has(state.view) ? '#catalog-search' : '#search').focus();
  }
});
document.addEventListener('error', event => {
  if (!(event.target instanceof HTMLImageElement)) return;
  const img = event.target;
  if (img.dataset.initials) img.replaceWith(document.createTextNode(img.dataset.initials));
  else if (img.classList.contains('card-art')) img.remove();
}, true);

CompCatalog.setup({ getJson, escape, keyName, normalize, resolveUnit, championArt, itemMarkup, checkedDate, announce,
  getState: () => state, getComps: liveComps, previewFor, sourceName, showDetails });
setView();
getJson('/assets/champions.json').then(catalog => {
  state.version = catalog.version;
  state.catalog = Object.fromEntries(Object.entries(catalog.data).map(([id, champ]) => [normalize(id), champ]));
  renderBoard();
  CompCatalog.redraw();
  if (openDetail) drawDetails(openDetail);
}).catch(() => {});
getJson('/assets/items.json').then(catalog => {
  state.itemVersion = catalog.version;
  state.items = Object.fromEntries(Object.values(catalog.data).map(item => [normalize(item.id), item]));
  state.itemNames = Object.fromEntries(Object.values(catalog.data).map(item => [keyName(item.name), item]));
  CompCatalog.redraw();
  if (openDetail) drawDetails(openDetail);
}).catch(() => {});
getJson('/assets/planner-19.json').then(planner => {
  state.planner = planner;
  if (openDetail) drawDetails(openDetail);
}).catch(() => {});
getJson('/assets/snapshot.json').then(feed => {
  for (const source of feed.sources) for (const comp of source.comps) if (comp.detail) previews.set(comp.id, comp);
  applyFeed(feed);
}).catch(() => {}).finally(() => updateFeed());
