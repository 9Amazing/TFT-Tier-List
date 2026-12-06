const { catalogSources, parseCatalog } = require('../lib/catalog.cjs');
const snapshot = require('../dist/assets/catalog-snapshot.json');

const cache = new Map();
const pending = new Map();
const lastGood = new Map(Object.entries(snapshot).flatMap(([view, sources]) => sources.map(source => [`${view}:${source.source}`, source])));

async function refreshSource(view, source) {
  const key = `${view}:${source.id}`;
  try {
    const response = await fetch(source.url, { headers: { Accept: 'text/html', 'User-Agent': 'CompLab/1.0 (TFT public data index)' }, signal: AbortSignal.timeout(6500) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = parseCatalog(source, await response.text(), new Date().toISOString());
    lastGood.set(key, data);
    return data;
  } catch {
    const previous = lastGood.get(key);
    return previous ? { ...previous, status: 'cached' } : { source: source.id, name: source.name, url: source.url, status: 'unavailable', rows: [] };
  }
}

async function getView(view) {
  const prior = cache.get(view);
  if (prior?.expires > Date.now()) return prior;
  if (!pending.has(view)) {
    const request = Promise.all(catalogSources[view].map(source => refreshSource(view, source))).then(sources => {
      const seconds = sources.every(source => source.status === 'live') ? 900 : 120;
      const result = { sources, seconds, expires: Date.now() + seconds * 1000 };
      cache.set(view, result);
      return result;
    }).finally(() => pending.delete(view));
    pending.set(view, request);
  }
  return pending.get(view);
}

module.exports = async (req, res) => {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const view = new URL(req.url, 'http://localhost').searchParams.get('view');
  if (!Object.hasOwn(catalogSources, view)) return res.status(400).json({ error: 'Unknown catalog' });
  const { sources, seconds } = await getView(view);
  res.setHeader('Vercel-CDN-Cache-Control', `max-age=${seconds}`);
  return res.status(200).json({ sources });
};
