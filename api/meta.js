const { sources, parseSource } = require('../lib/sources.cjs');
const seed = require('../dist/assets/snapshot.json');

const freshness = 15 * 60 * 1000;
const retryWait = 2 * 60 * 1000;
let cache;
let pending;
const lastGood = new Map(seed.sources.map(source => [source.source, source]));

async function fetchSource(source) {
  try {
    const response = await fetch(source.url, {
      headers: { 'User-Agent': 'CompLab/1.0 (TFT public tier-list index)', Accept: 'text/html' },
      signal: AbortSignal.timeout(5500),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const result = parseSource(source, await response.text(), new Date().toISOString());
    lastGood.set(source.id, result);
    return result;
  } catch (error) {
    console.warn(`${source.name}: ${error.message}`);
    const previous = lastGood.get(source.id);
    return previous ? { ...previous, status: 'cached' } : {
      source: source.id, name: source.name, url: source.url, status: 'unavailable', comps: [],
    };
  }
}

async function getMeta() {
  if (cache?.expires > Date.now()) return cache.data;
  if (!pending) {
    pending = Promise.all(sources.map(fetchSource)).then(results => {
      const allLive = results.every(result => result.status === 'live');
      const data = { sources: results };
      cache = { data, allLive, expires: Date.now() + (allLive ? freshness : retryWait) };
      return data;
    }).finally(() => { pending = undefined; });
  }
  return pending;
}

module.exports = async (req, res) => {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const data = await getMeta();
  res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
  res.setHeader('Vercel-CDN-Cache-Control', cache.allLive ? 'max-age=900, stale-while-revalidate=120' : 'max-age=120');
  return res.status(200).json(data);
};
