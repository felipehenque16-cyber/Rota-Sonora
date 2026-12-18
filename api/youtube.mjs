import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from "node:crypto";

const AUTH="https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN="https://oauth2.googleapis.com/token";
const YT="https://www.googleapis.com/youtube/v3/";
const ORIGIN="https://rota-sonora1.vercel.app";
const SCOPE="https://www.googleapis.com/auth/youtube.force-ssl";
const ST="__Host-trilhe_state", SS="__Host-trilhe_session";
const styles=new Map([["brasil","MPB pop brasileiro áudio oficial"],["pop","pop hits official audio"],["rock","rock clássico official audio"],["sertanejo","sertanejo áudio oficial"]]);
const idPattern=/^[A-Za-z0-9_-]{11}$/;
const playlistPattern=/^[A-Za-z0-9_-]{8,100}$/;
const random=(length=32)=>randomBytes(length).toString("base64url");
const digest=v=>createHash("sha256").update(v).digest();
const config=()=> {
  const id=process.env.GOOGLE_CLIENT_ID, secret=process.env.GOOGLE_CLIENT_SECRET, seal=process.env.TRILHE_SESSION_SECRET;
  if (!id || !secret || !seal || seal.length<32) return null;
  return {id,secret,key:digest("trilhe-cookie-v1:"+seal),redirect:ORIGIN+"/api/youtube"};
};
const head=()=>new Headers({"Cache-Control":"no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff"});
const json=(data,status=200,h=head())=>Response.json(data,{status,headers:h});
const cookie=(k,v,age)=>k+"="+v+"; Path=/; Max-Age="+age+"; HttpOnly; Secure; SameSite=Lax";
const cookies=(request,key)=>request.headers.get("cookie")?.split(";").map(s=>s.trim()).find(s=>s.startsWith(key+"="))?.slice(key.length+1) || "";
function seal(config,value) {
  const iv=randomBytes(12), cipher=createCipheriv("aes-256-gcm",config.key,iv);
  const body=Buffer.concat([cipher.update(JSON.stringify(value),"utf8"),cipher.final()]);
  return Buffer.concat([iv,cipher.getAuthTag(),body]).toString("base64url");
}
function unseal(config,value,type) {
  try {
    if (!value || value.length>5900 || !/^[\w-]+$/.test(value)) return null;
    const raw=Buffer.from(value,"base64url");
    const cipher=createDecipheriv("aes-256-gcm",config.key,raw.subarray(0,12));
    cipher.setAuthTag(raw.subarray(12,28));
    const decoded=JSON.parse(Buffer.concat([cipher.update(raw.subarray(28)),cipher.final()]).toString("utf8"));
    return decoded.type===type && decoded.exp>Date.now() ? decoded : null;
  } catch {return null;}
}
function equal(a,b) {
  if (typeof a!=="string" || typeof b!=="string" || a.length!==b.length) return false;
  const left=Buffer.from(a),right=Buffer.from(b);
  return left.length===right.length && timingSafeEqual(left,right);
}
function go(location,h=head()) {h.set("Location",location);return new Response(null,{status:303,headers:h});}
function back(status,h=head()) {return go("/travel.html?music="+status+"#music-panel",h);}
const session=(request,c)=>unseal(c,cookies(request,SS),"session");

export async function GET(request) {
  const url=new URL(request.url), action=url.searchParams.get("action")||(url.searchParams.has("state")||url.searchParams.has("code")||url.searchParams.has("error")?"callback":"status"), c=config();
  if (action==="status") return json({configured:Boolean(c&&url.origin===ORIGIN),connected:Boolean(c&&url.origin===ORIGIN&&session(request,c))});
  if (!c || url.origin!==ORIGIN) return back("setup");
  if (action==="start") {
    const h=head(), state=random(), verifier=random(48);
    h.append("Set-Cookie",cookie(ST,seal(c,{type:"state",state,verifier,exp:Date.now()+600000}),600));
    const query=new URLSearchParams({client_id:c.id,redirect_uri:c.redirect,response_type:"code",scope:SCOPE,state,code_challenge:digest(verifier).toString("base64url"),code_challenge_method:"S256",access_type:"online",prompt:"select_account"});
    return go(AUTH+"?"+query,h);
  }
  if (action!=="callback") return json({code:"not_found"},404);
  const h=head();
  h.append("Set-Cookie",cookie(ST,"",0));
  const s=unseal(c,cookies(request,ST),"state"), code=url.searchParams.get("code");
  if (!s || !equal(s.state,url.searchParams.get("state")) || url.searchParams.has("error") || !code || code.length>1800) return back("cancelled",h);
  try {
    const exchange=await fetch(TOKEN,{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({code,client_id:c.id,client_secret:c.secret,redirect_uri:c.redirect,grant_type:"authorization_code",code_verifier:s.verifier}),signal:AbortSignal.timeout(8000),redirect:"error"});
    const t=await exchange.json();
    if (!exchange.ok || typeof t.access_token!=="string" || t.access_token.length>1800 || !t.scope?.split(/\s+/).includes(SCOPE) || !Number.isFinite(t.expires_in)) return back("failed",h);
    const age=Math.min(3500,Math.floor(t.expires_in)-30);
    if (age<30) return back("failed",h);
    h.append("Set-Cookie",cookie(SS,seal(c,{type:"session",sid:random(16),token:t.access_token,exp:Date.now()+age*1000}),age));
    return back("connected",h);
  } catch {return back("failed",h);}
}

class ApiError extends Error { constructor(code,status) {super(code);this.status=status;} }
async function youtube(resource,query,session,body) {
  const url=new URL(resource,YT);
  url.search=new URLSearchParams(query);
  let read,data;
  try {
    const headers={Authorization:"Bearer "+session.token,Accept:"application/json"};
    if (body) headers["Content-Type"]="application/json";
    read=await fetch(url,{method:body?"POST":"GET",headers,body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(4800),redirect:"error"});
    data=await read.json();
  } catch {throw new ApiError("network",502);}
  if (!read.ok) {
    const reason=data?.error?.errors?.[0]?.reason;
    if (read.status===401) throw new ApiError("expired",401);
    if (["quotaExceeded","dailyLimitExceeded","userRateLimitExceeded","rateLimitExceeded"].includes(reason)||read.status===429) throw new ApiError("quota",429);
    if (["youtubeSignupRequired","channelRequired","channelNotFound"].includes(reason)) throw new ApiError("channel",400);
    if (["accessNotConfigured","insufficientPermissions","forbidden"].includes(reason)) throw new ApiError("permission",403);
    if (read.status>=500) throw new ApiError("network",502);
    throw new ApiError("youtube",422);
  }
  return data;
}
const parseDuration=value=>{
  const m=/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(value||"");
  return m ? (+m[1]||0)*3600+(+m[2]||0)*60+(+m[3]||0) : 0;
};
function playableInBR(details) {
  const region=details?.regionRestriction;
  return (!Array.isArray(region?.allowed)||region.allowed.includes("BR")) &&
    (!Array.isArray(region?.blocked)||!region.blocked.includes("BR"));
}
function pickTracks(items,ids,target) {
  const map=new Map(items.map(item=>[item.id,item]));
  const selected=[];
  let total=0;
  for (const id of ids) {
    const item=map.get(id), details=item?.contentDetails;
    const seconds=parseDuration(details?.duration);
    const title=String(item?.snippet?.title||"").slice(0,160);
    if (!item||item.status?.privacyStatus!=="public"||item.snippet?.liveBroadcastContent!=="none"||
        seconds<75||seconds>900||!title||!playableInBR(details)||details?.contentRating?.ytRating==="ytAgeRestricted") continue;
    if (selected.length && total+seconds>target && target-total<total+seconds-target) continue;
    selected.push({id,title,channel:String(item.snippet.channelTitle||"").slice(0,100),seconds});
    total+=seconds;
    if(total>=target||selected.length>=32)break;
  }
  return {tracks:selected,total};
}

const busyBySession=new Set();
const recentlyCreated=new Map();
async function readBody(request) {
  const body=await request.text();
  if(body.length>6500)throw new ApiError("invalid",400);
  try {return JSON.parse(body);} catch {throw new ApiError("invalid",400);}
}
export async function POST(request) {
  const url=new URL(request.url), action=url.searchParams.get("action"), c=config(), h=head();
  if (!c || url.origin!==ORIGIN) return json({code:"setup"},503,h);
  if (request.headers.get("origin")!==ORIGIN || !/^application\/json(?:;|$)/i.test(request.headers.get("content-type")||"")) return json({code:"forbidden"},403,h);
  if (action==="disconnect") {
    h.append("Set-Cookie",cookie(ST,"",0));
    h.append("Set-Cookie",cookie(SS,"",0));
    return json({connected:false},200,h);
  }
  const s=session(request,c);
  if (!s) return json({code:"expired"},401,h);
  if (!["suggest","create"].includes(action)) return json({code:"not_found"},404,h);
  if(busyBySession.has(s.sid)) return json({code:"busy"},429,h);
  busyBySession.add(s.sid);
  try {
    const data=await readBody(request);
    if (action==="suggest") {
      const target=data?.seconds, style=styles.get(data?.style);
      if (!style || !Number.isInteger(target) || target<60 || target>86400) throw new ApiError("invalid",400);
      const found=await youtube("search",{part:"snippet",type:"video",videoCategoryId:"10",maxResults:"50",q:style,regionCode:"BR",relevanceLanguage:"pt",safeSearch:"moderate"},s);
      let ids=[...new Set((found.items||[]).map(v=>v.id?.videoId).filter(v=>idPattern.test(v||"")))];
      if (!ids.length) return json({code:"no_tracks"},422,h);
      const info=await youtube("videos",{part:"snippet,contentDetails,status",id:ids.join(",")},s);
      const {tracks,total}=pickTracks(info.items||[],ids,target);
      if (!tracks.length) return json({code:"no_tracks"},422,h);
      const planId=random(18);
      return json({tracks,total,target,plan:seal(c,{type:"plan",sid:s.sid,planId,ids:tracks.map(t=>t.id),exp:Math.min(s.exp,Date.now()+600000)})},200,h);
    }
    const plan=unseal(c,data?.plan,"plan"), name=String(data?.title||"").trim().replace(/[\x00-\x1f\x7f<>]/g,"").slice(0,100);
    if (!plan || plan.sid!==s.sid || !name || !Array.isArray(data?.ids) || data.ids.length<1 || data.ids.length>32) throw new ApiError("invalid",400);
    const selected=[...new Set(data.ids)];
    if(selected.some(id=>typeof id!=="string"||!idPattern.test(id)||!plan.ids.includes(id))) throw new ApiError("invalid",400);
    for (const [k,value] of recentlyCreated) if (value.exp<Date.now()) recentlyCreated.delete(k);
    if (recentlyCreated.has(plan.planId)) return json(recentlyCreated.get(plan.planId).result,200,h);
    // Leave enough time to return the link even if the playlist is partial.
    const deadline=performance.now()+38000;
    const list=await youtube("playlists",{part:"snippet,status"},s,{
      snippet:{title:name},status:{privacyStatus:"private"}
    });
    if (!playlistPattern.test(list.id||"")) throw new ApiError("unknown_create",502);
    const outcome={playlistUrl:"https://music.youtube.com/playlist?list="+list.id,youtubeUrl:"https://www.youtube.com/playlist?list="+list.id,added:0,requested:selected.length,stopped:null};
    for (const id of selected) {
      if(performance.now()+4800>=deadline){outcome.stopped="time";break;}
      try {
        await youtube("playlistItems",{part:"snippet"},s,{snippet:{playlistId:list.id,resourceId:{kind:"youtube#video",videoId:id}}});
        outcome.added++;
      } catch(e) {
        outcome.stopped=e.message;
        break;
      }
    }
    recentlyCreated.set(plan.planId,{exp:plan.exp,result:outcome});
    return json(outcome,200,h);
  } catch (e) {
    const code=e instanceof ApiError?e.message:"unexpected";
    if (code==="expired") h.append("Set-Cookie",cookie(SS,"",0));
    return json({code},e instanceof ApiError?e.status:500,h);
  } finally {busyBySession.delete(s.sid);}
}
