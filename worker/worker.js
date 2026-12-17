// Cloudflare Worker: tiny CORS proxy limited to Steam store endpoints.
// Deploy: see README.md ("Proxy Steam").
const ALLOWED_HOSTS = new Set(['store.steampowered.com', 'api.steampowered.com']);

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Max-Age': '86400',
};

export default {
  async fetch(request, env, ctx) {
    if (request.method === 'OPTIONS') return new Response(null, { headers: CORS });
    if (request.method !== 'GET') return new Response('Method not allowed', { status: 405, headers: CORS });

    const target = new URL(request.url).searchParams.get('url');
    if (!target) return new Response('ok - use ?url=', { headers: CORS });

    let url;
    try { url = new URL(target); } catch { return new Response('Bad url', { status: 400, headers: CORS }); }
    if (url.protocol !== 'https:' || !ALLOWED_HOSTS.has(url.hostname)) {
      return new Response('Host not allowed', { status: 403, headers: CORS });
    }

    const cache = caches.default;
    const cacheKey = new Request(url.toString());
    let res = await cache.match(cacheKey);
    if (!res) {
      const upstream = await fetch(url.toString(), {
        headers: {
          'User-Agent': 'Mozilla/5.0 (game-picker proxy)',
          'Accept-Language': 'pl,en;q=0.8',
          Cookie: 'birthtime=0; lastagecheckage=1-January-1980; mature_content=1; wants_mature_content=1',
        },
      });
      res = new Response(upstream.body, upstream);
      res.headers.set('Cache-Control', 'public, max-age=3600');
      res.headers.delete('Set-Cookie');
      if (upstream.ok) ctx.waitUntil(cache.put(cacheKey, res.clone()));
    }
    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries(CORS)) out.headers.set(k, v);
    return out;
  },
};
