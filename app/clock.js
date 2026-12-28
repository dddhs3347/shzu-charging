(function(global){
'use strict';
// Shared by the client and the trusted timer. All times refer to sample times, not taps.
const GAP = 6 * 60000;
const keyOf = (c,s,p) => JSON.stringify([c,s,p.id,String(p.code || '')]);
function observe(previous,snapshot,now) {
  const at = Date.parse(snapshot && snapshot.data_at);
  if (!Number.isFinite(at) || snapshot.stale || !Array.isArray(snapshot.campuses) ||
      at > now + 60000 || now-at > GAP || (previous && previous.at >= at)) return previous;
  const prior = previous && at-previous.at <= GAP ? previous.starts : {};
  const starts = {}, seen = new Set();
  const blocked = new Set((snapshot.sources || []).filter(x=>x && (x.ok===false || x.port_watch_ok===false || x.throttled || x.frozen_ports>0)).map(x=>x.source_id || x.id));
  // Rebuilding only the busy subset drops released, missing and disconnected devices in O(N).
  for (const c of snapshot.campuses) for (const s of c.stations || []) {
    if (!c.id || !s.id || blocked.has(s.source_id)) continue;
    for (const p of s.devices || []) {
      if (!p.id || p.watchable===false) continue;
      const k=keyOf(c.id,s.id,p);
      if (seen.has(k)) { delete starts[k]; continue; }
      seen.add(k);
      if (p.status!=='busy') continue;
      const actual = Date.parse(p.busy_since);
      const old=prior && prior[k];
      starts[k]=actual>0 && actual<=at ? actual : old>0 && old<=at ? old : at;
    }
  }
  return {at,starts};
}
function duration(ms) {
  const minutes=Math.floor(Math.max(0,ms)/60000);
  if (!minutes) return '不足 1 分钟';
  const hours=Math.floor(minutes/60);
  return (hours ? hours+' 小时 ' : '')+(minutes%60)+' 分钟';
}
function rank(ports,clock) {
  if (!clock) return [];
  return ports.filter(p=>p.status==='busy' && !p.feedback_flagged).map(p=>({
    port:p, since:clock.starts[keyOf(p.campusId,p.stationId,p)]
  })).filter(x=>x.since>0).sort((a,b)=>a.since-b.since || a.port.id.localeCompare(b.port.id));
}
global.PortClock={observe,keyOf,rank,duration,GAP};

})(window);