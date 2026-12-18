import assert from 'node:assert/strict';
import {GET,POST} from '../api/youtube.mjs';
const origin='https://rota-sonora1.vercel.app';
const request=(search,opts)=>new Request(origin+'/api/youtube'+search,opts);
const config=()=>{process.env.GOOGLE_CLIENT_ID='test.apps.googleusercontent.com';process.env.GOOGLE_CLIENT_SECRET='test-client-secret';process.env.TRILHE_SESSION_SECRET='test-session-secret-do-not-use-0123456789';};
assert.deepEqual(await (await GET(request('?action=status'))).json(),{configured:false,connected:false});
config();
const start=await GET(request('?action=start'));
const location=new URL(start.headers.get('location'));
assert.equal(location.hostname,'accounts.google.com');
assert.equal(location.searchParams.get('code_challenge_method'),'S256');
assert.equal(location.searchParams.get('redirect_uri'),origin+'/api/youtube');
const ck=start.headers.getSetCookie()[0].split(';')[0];
assert.ok(start.headers.getSetCookie()[0].includes('HttpOnly; Secure; SameSite=Lax'));
const bad=await GET(request('?code=abc&state=wrong',{headers:{cookie:ck}}));
assert.equal(bad.headers.get('location'),'/travel.html?music=cancelled#music-panel');
const log=[];
let addCount=0, makePartial=false, slow=false, tick=0;
const ids=Array.from({length:12},(_,i)=>'ABCDabc'+String(i).padStart(4,'0'));
const parts=ids.map((id,i)=>({id,snippet:{title:'Track '+i,channelTitle:'Demo',liveBroadcastContent:'none'},status:{privacyStatus:'public'},contentDetails:{duration:'PT3M',...(i===3?{regionRestriction:{blocked:['BR']}}:{})}}));
globalThis.fetch=async (u,o)=>{
 const url=new URL(u);log.push({url,opts:o});
 if(url.hostname==='oauth2.googleapis.com'){
    assert.ok(o.body.get('code_verifier').length>=43);
    return Response.json({access_token:'test-bearer',scope:'https://www.googleapis.com/auth/youtube.force-ssl',expires_in:3600});
 }
 assert.equal(o.headers.Authorization,'Bearer test-bearer');
 if(url.pathname.endsWith('/search'))return Response.json({items:ids.map(videoId=>({id:{videoId}}))});
 if(url.pathname.endsWith('/videos'))return Response.json({items:parts});
 if(url.pathname.endsWith('/playlists')){
   if(slow)tick+=4500;
   assert.equal(JSON.parse(o.body).status.privacyStatus,'private');
   return Response.json({id:'PLplaylistDemo_123'});
 }
 if(url.pathname.endsWith('/playlistItems')){
   addCount++;
   if(slow)tick+=4500;
   if(makePartial&&addCount>1)return Response.json({error:{errors:[{reason:'quotaExceeded'}]}},{status:403});
   return Response.json({id:'item'});
 }
 throw Error('unexpected host');
};
const callback=await GET(request('?code=abc&state='+location.searchParams.get('state'),{headers:{cookie:ck}}));
assert.equal(callback.headers.get('location'),'/travel.html?music=connected#music-panel');
const ss=callback.headers.getSetCookie().find(line=>line.startsWith('__Host-trilhe_session=')).split(';')[0];
assert.ok(!ss.includes('test-bearer'));
const call=(action,data,site=origin,cookie=ss)=>POST(request('?action='+action,{method:'POST',headers:{origin:site,'Content-Type':'application/json',cookie},body:JSON.stringify(data)}));
assert.equal((await call('suggest',{seconds:520,style:'brasil'},'https://other.test')).status,403);
const proposal=await (await call('suggest',{seconds:520,style:'brasil'})).json();
assert.equal(proposal.tracks.length,3);
assert.equal(proposal.total,540);
assert.equal(log.filter(o=>o.opts.method==='POST'&&o.url.hostname.includes('youtube')).length,0);
assert.equal((await call('create',{title:'Viagem',plan:proposal.plan,ids:['XBCDabc0123']})).status,400);
const done=await (await call('create',{title:'Viagem',plan:proposal.plan,ids:ids.slice(0,3)})).json();
assert.equal(done.added,3);
assert.ok(done.playlistUrl.includes('music.youtube.com'));
const duplicate=await (await call('create',{title:'Viagem',plan:proposal.plan,ids:ids.slice(0,3)})).json();
assert.equal(duplicate.added,3);
assert.equal(addCount,3);
makePartial=true;addCount=0;
const p2=await (await call('suggest',{seconds:520,style:'brasil'})).json();
const partial=await (await call('create',{title:'Viagem',plan:p2.plan,ids:ids.slice(0,3)})).json();
assert.equal(partial.added,1);
assert.equal(partial.stopped,'quota');
slow=true;makePartial=false;addCount=0;
const originalPerformance=globalThis.performance;
const longPlan=await (await call('suggest',{seconds:2100,style:'brasil'})).json();
assert.equal(longPlan.tracks.length,11);
let deadlineResult;
try {
  globalThis.performance={now:()=>tick};
  deadlineResult=await (await call('create',{title:'Viagem longa',plan:longPlan.plan,ids:longPlan.tracks.map(t=>t.id)})).json();
} finally { globalThis.performance=originalPerformance; }
assert.equal(deadlineResult.stopped,'time');
assert.equal(deadlineResult.requested,11);
assert.equal(deadlineResult.added,7);
assert.equal(tick,36000);
assert.ok(deadlineResult.playlistUrl.startsWith('https://music.youtube.com/'));
const disconnect=await call('disconnect',{});
assert.match(disconnect.headers.getSetCookie().join(';'),/__Host-trilhe_session=; Path=\/; Max-Age=0/);
assert.equal((await call('create',{},origin,'')).status,401);
console.log('PASS OAuth redirect, state, PKCE, token encryption, origin, preview only, private creation, plan integrity, duplicate local guard, partial creation, slow-upstream cutoff and disconnect.');
