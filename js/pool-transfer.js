// Read portable pools and original gs-state-v1 exports. Ignore embedded
// URLs, HTML, and settings. Imported metadata is fetched independently.
export function readPool(data,codeOf) {
  if (!Array.isArray(data?.games) || data.games.length>24) throw Error('pool');
  const seen=new Set(), codes=new Set();
  const label=v=>String(v||'Widz').slice(0,50);
  const ownerId=v=>/^(?:\d{1,20}|host|sim-[\w-]{1,30})$/.test(String(v))?String(v):null;
  const rating=n=>Number.isInteger(n) && n>=1 && n<=5;
  return data.games.map((g,i)=>{
    const appid=String(g.appid);
    if (!/^[1-9]\d{0,9}$/.test(appid) || Number(appid)>4294967295 || seen.has(appid)) throw Error('id');
    seen.add(appid);
    const code=g.code ?? codeOf(i);
    if (typeof code!=='string' || !/^[A-HJ-NP-Z]$/.test(code) || codes.has(code)) throw Error('code');
    codes.add(code);
    const r=data.ratings?.[appid] || g;
    const votes=Object.fromEntries(Object.entries(r.votes || {}).filter(([id,n])=>ownerId(id) && rating(n)));
    const owner=ownerId(g.owner ?? g.addedBy?.id) || 'host';
    const support=[],supportIds=[], used=new Set([owner]);
    for (const [j,value] of (g.supportIds||[]).entries()) {
      const id=ownerId(value);
      if (id && !used.has(id)) { supportIds.push(id);support.push(label(g.support?.[j]));used.add(id); }
    }
    return {appid,code,by:label(g.by ?? g.addedBy?.name),owner,support,supportIds,
      hidden:!!g.hidden || g.nsfwOverride===true,out:false,streamer:rating(r.streamer)?r.streamer:null,votes};
  });
}
