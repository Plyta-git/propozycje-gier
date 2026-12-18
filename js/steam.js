// Steam link parsing and data fetching (through a CORS proxy).
const ASSET = 'https://shared.akamai.steamstatic.com/store_item_assets/';
const VIDEO = 'https://video.akamai.steamstatic.com/store_trailers/';
const LEGACY_CDN = 'https://cdn.akamai.steamstatic.com/steam/apps/';

// Content descriptor ids: 1 some nudity/sexual, 2 violence/gore, 3 adult only sexual, 4 frequent nudity/sexual, 5 general mature
const NSFW_DESCRIPTORS = [3, 4];
const NSFW_DESCRIPTORS_STRICT = [1, 3, 4];
const NSFW_TAGS = [9130, 24904]; // Hentai, NSFW
const NSFW_TAGS_STRICT = [9130, 24904, 6650]; // + Nudity

export function parseSteamLink(text) {
  const s = String(text || '');
  let m = s.match(/(?:store\.steampowered\.com|steamcommunity\.com)\/(?:agecheck\/)?app\/(\d+)(?:\/([^\s/?#]+))?/i);
  if (m) return { appid: m[1], slug: m[2] ? decodeURIComponent(m[2]) : '' };
  m = s.match(/s\.team\/a\/(\d+)/i);
  if (m) return { appid: m[1], slug: '' };
  m = s.match(/steam:\/\/(?:store|run)\/(\d+)/i);
  if (m) return { appid: m[1], slug: '' };
  return null;
}

export function slugToTitle(slug, appid) {
  if (!slug) return `Gra #${appid}`;
  return slug.replace(/_+/g, ' ').trim();
}

export function storeUrl(appid) {
  return `https://store.steampowered.com/app/${appid}/`;
}

function proxied(proxy, url) {
  const base = proxy.trim().replace(/\/+$/, '');
  return `${base}/?url=${encodeURIComponent(url)}`;
}

async function getJson(proxy, url, signal) {
  const res = await fetch(proxied(proxy, url), {signal});
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

const tagCache = {};
async function getTagNames(proxy, language, signal) {
  const key = `gs-tags-${language}`;
  if (tagCache[key]) return tagCache[key];
  try {
    const cached = JSON.parse(localStorage.getItem(key) || 'null');
    if (cached && Date.now() - cached.t < 7 * 864e5) return (tagCache[key] = cached.map);
  } catch {}
  const data = await getJson(proxy, `https://api.steampowered.com/IStoreService/GetTagList/v1/?language=${language}`,signal);
  const map = {};
  for (const t of data?.response?.tags || []) map[t.tagid] = t.name;
  try { localStorage.setItem(key, JSON.stringify({ t: Date.now(), map })); } catch {}
  return (tagCache[key] = map);
}

export async function testProxy(proxy) {
  const data = await getJson(proxy, 'https://api.steampowered.com/IStoreService/GetTagList/v1/?language=english');
  if (!data?.response?.tags?.length) throw new Error('Nieprawidłowa odpowiedź');
  return true;
}

export function limitedData(appid, slug) {
  return {
    name: slugToTitle(slug, appid),
    limited: true,
    header: `${LEGACY_CDN}${appid}/header.jpg`,
    capsule: `${LEGACY_CDN}${appid}/capsule_616x353.jpg`,
    tags: [],
    tagIds: [],
    descriptors: [],
    screenshots: [],
    trailers: [],
  };
}

export async function fetchGame(appid, { proxy, language = 'polish', signal }) {
  if (!proxy) throw new Error('no-proxy');
  const country = language === 'polish' ? 'PL' : 'US';
  const input = {
    ids: [{ appid: Number(appid) }],
    context: { language, country_code: country, steam_realm: 1 },
    data_request: {
      include_assets: true,
      include_release: true,
      include_platforms: true,
      include_screenshots: true,
      include_trailers: true,
      include_ratings: true,
      include_tag_count: 20,
      include_reviews: true,
      include_basic_info: true,
    },
  };
  const url = `https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json=${encodeURIComponent(JSON.stringify(input))}`;
  const [data, tagNames] = await Promise.all([
    getJson(proxy, url, signal),
    getTagNames(proxy, language, signal).catch(() => ({})),
  ]);
  const it = data?.response?.store_items?.[0];
  if (!it || it.success !== 1 || !it.name) throw new Error('not-found');
  return normalize(it, tagNames);
}

function assetUrl(it, file) {
  if (!file) return '';
  const fmt = it.assets?.asset_url_format || `steam/apps/${it.appid}/\${FILENAME}`;
  return ASSET + fmt.replace('${FILENAME}', file);
}

function normalize(it, tagNames) {
  const tagIds = (it.tags?.length ? it.tags.map((t) => t.tagid) : it.tagids) || [];
  const shots = [
    ...(it.screenshots?.all_ages_screenshots || []),
    ...(it.screenshots?.mature_content_screenshots || []),
  ].sort((a, b) => (a.ordinal ?? 0) - (b.ordinal ?? 0));

  const trailers = [...(it.trailers?.highlights || []), ...(it.trailers?.other_trailers || [])].map((t) => {
    const hls = t.adaptive_trailers?.find((a) => a.encoding === 'hls_h264');
    const micro = t.microtrailer?.find((m) => m.type === 'video/mp4') || t.microtrailer?.[0];
    const fmt = t.trailer_url_format || 'steam/apps/${FILENAME}';
    return {
      name: t.trailer_name || 'Trailer',
      hls: hls ? VIDEO + hls.cdn_path : '',
      micro: micro ? VIDEO + micro.filename : '',
      poster: t.screenshot_full ? ASSET + fmt.replace('${FILENAME}', t.screenshot_full) : '',
      thumb: t.screenshot_medium ? ASSET + fmt.replace('${FILENAME}', t.screenshot_medium) : '',
    };
  }).filter((t) => t.hls || t.micro);

  const reviews = it.reviews?.summary_filtered;
  const price = it.is_free ? 'Darmowa' : it.best_purchase_option?.formatted_final_price || '';
  return {
    name: it.name,
    type: it.type,
    limited: false,
    header: assetUrl(it, it.assets?.header) || `${LEGACY_CDN}${it.appid}/header.jpg`,
    capsule: assetUrl(it, it.assets?.main_capsule) || assetUrl(it, it.assets?.header),
    hero: assetUrl(it, it.assets?.library_hero),
    shortDesc: it.basic_info?.short_description || '',
    developers: (it.basic_info?.developers || []).map((d) => d.name),
    publishers: (it.basic_info?.publishers || []).map((d) => d.name),
    release: it.release?.steam_release_date || it.release?.original_release_date || 0,
    comingSoon: !!it.release?.is_coming_soon,
    customRelease: it.release?.custom_release_date_message || '',
    tagIds,
    tags: tagIds.map((id) => tagNames[id]).filter(Boolean),
    descriptors: it.content_descriptorids || [],
    reviews: reviews ? { label: reviews.review_score_label, percent: reviews.percent_positive, count: reviews.review_count } : null,
    price,
    discount: it.best_purchase_option?.discount_pct || 0,
    platforms: { win: !!it.platforms?.windows, mac: !!it.platforms?.mac, linux: !!it.platforms?.steamos_linux, deck: it.platforms?.steam_deck_compat_category || 0 },
    screenshots: shots.map((s) => ({
      full: ASSET + s.filename,
      thumb: ASSET + s.filename.replace(/\.jpg/i, '.600x338.jpg'),
    })),
    trailers,
  };
}

export function isNsfwData(data, strict) {
  if (!data) return false;
  const desc = strict ? NSFW_DESCRIPTORS_STRICT : NSFW_DESCRIPTORS;
  const tags = strict ? NSFW_TAGS_STRICT : NSFW_TAGS;
  return (data.descriptors || []).some((d) => desc.includes(d)) || (data.tagIds || []).some((t) => tags.includes(t));
}
