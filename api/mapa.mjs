const searchHost = "https://photon.komoot.io/api/";
const routeHost = "https://routing.openstreetmap.de/routed-car/route/v1/driving/";
const reply = (payload, status=200) => Response.json(payload,{
  status, headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}
});
let nextRouteAt = 0;

function coordinate(params, key, max) {
  const value = params.get(key);
  if (!value || !/^-?\d{1,3}(\.\d{1,6})?$/.test(value)) return null;
  const number = Number(value);
  return Math.abs(number) <= max ? number : null;
}

export async function GET(request) {
  const params = new URL(request.url).searchParams;
  const type = params.get("type");
  let endpoint;
  if (type === "search") {
    const q = (params.get("q") || "").trim().replace(/\s+/g," ");
    if (q.length < 3 || q.length > 160 || /[\x00-\x1f\x7f]/.test(q)) return reply({code:"InvalidQuery"},400);
    endpoint = new URL(searchHost);
    endpoint.searchParams.set("q",q);
    endpoint.searchParams.set("limit","5");
  } else if (type === "route") {
    const parts = [["fromLon",180],["fromLat",90],["toLon",180],["toLat",90]].map(([key,max])=>coordinate(params,key,max));
    if (parts.includes(null) || (parts[0]===parts[2] && parts[1]===parts[3])) return reply({code:"InvalidQuery"},400);
    const [a,b,c,d] = parts;
    endpoint = new URL(routeHost + a + "," + b + ";" + c + "," + d);
    endpoint.searchParams.set("overview","false");
    endpoint.searchParams.set("steps","false");
    endpoint.searchParams.set("radiuses","5000;5000");
    // Light-use demo: space upstream route calls within each warm instance.
    const now = Date.now();
    const wait = Math.max(0,nextRouteAt-now);
    if (wait > 2200) return reply({code:"Busy"},429);
    nextRouteAt = now + wait + 1050;
    if (wait) await new Promise(resolve=>setTimeout(resolve,wait));
  } else {
    return reply({code:"InvalidQuery"},400);
  }

  try {
    const upstream = await fetch(endpoint,{
      headers:{Accept:"application/json","User-Agent":"Trilhe-Rota-Sonora/1.0 (https://rota-sonora1.vercel.app/)"},
      redirect:"error", signal:AbortSignal.timeout(8500), cache:"no-store"
    });
    if (upstream.status===429) return reply({code:"Busy"},429);
    if (!upstream.ok && upstream.status!==400) return reply({code:"Unavailable"},502);
    const payload = await upstream.json();
    if (!upstream.ok && !["NoRoute","NoSegment"].includes(payload?.code)) return reply({code:"Unavailable"},502);
    if (type==="route") {
      const first = payload?.routes?.[0];
      payload.routes = first ? [{duration:first.duration,distance:first.distance}] : [];
      return reply({code:payload.code,routes:payload.routes},upstream.status);
    }
    return Array.isArray(payload?.features) ? reply({features:payload.features.slice(0,5)}) : reply({code:"Unavailable"},502);
  } catch {
    return reply({code:"Unavailable"},502);
  }
}
