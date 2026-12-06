const { compTarget, parseDetail } = require('../lib/comp-detail.cjs');
const snapshot = require('../dist/assets/details.json');

module.exports = async (req, res) => {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const params = new URL(req.url, 'http://localhost').searchParams;
  const source = params.get('source');
  const path = params.get('path');
  const target = compTarget(source, path);
  if (!target) return res.status(400).json({ error: 'Unknown composition' });

  try {
    const response = await fetch(target.url, {
      headers: { 'User-Agent': 'CompLab/1.0 (TFT public tier-list index)', Accept: 'text/html' },
      signal: AbortSignal.timeout(5500),
      redirect: 'error',
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const detail = parseDetail(target, await response.text());
    if (!detail) throw new Error('The lineup could not be read');
    res.setHeader('Vercel-CDN-Cache-Control', 'max-age=900, stale-while-revalidate=120');
    return res.status(200).json(detail);
  } catch {
    const detail = snapshot[`${source}:${path}`];
    if (!detail) return res.status(503).json({ error: 'Lineup temporarily unavailable' });
    res.setHeader('Vercel-CDN-Cache-Control', 'max-age=120');
    return res.status(200).json({ ...detail, cached: true });
  }
};
