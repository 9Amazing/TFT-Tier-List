const { load } = require('cheerio');
const { analyticsDetail, coachDetail } = require('./lineups.cjs');

const adapters = {
  analytics: { origin: 'https://tftanalytics.com', path: /^\/en\/comps\/[a-z0-9-]{1,100}$/, parse: analyticsDetail },
  coach: { origin: 'https://tftcoach.com', path: /^\/comps\/[a-z0-9-]{1,100}$/, parse: coachDetail },
};

function compTarget(source, path) {
  if (!Object.hasOwn(adapters, source) || !adapters[source].path.test(path)) return null;
  const adapter = adapters[source];
  return { url: new URL(path, adapter.origin).href, parse: adapter.parse };
}

function parseDetail(target, html) {
  return target.parse(load(html));
}

module.exports = { compTarget, parseDetail };
