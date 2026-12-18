(() => {
  const $=id=>document.getElementById("music-"+id);
  const suggest=$("suggest"), create=$("create"), status=$("status"), tracks=$("tracks");
  const cacheKey="trilhe:music-route-seconds";
  const validSeconds=value=>Number.isFinite(value)&&value>=60&&value<=86400;
  const format=seconds=>{
    const minutes=Math.max(1,Math.round(seconds/60));
    return minutes>=60?Math.floor(minutes/60)+" h "+(minutes%60)+" min":minutes+" min";
  };
  let duration=0, configured=false, connected=false, pending=false, plan=null, generation=0;
  const params=new URLSearchParams(location.search);
  const callback=params.get("music");
  if(callback) {
    try {duration=Number(sessionStorage.getItem(cacheKey));sessionStorage.removeItem(cacheKey);} catch {}
    params.delete("music");
    const query=params.toString();
    history.replaceState(null,"",location.pathname+(query?"?"+query:"")+location.hash);
  }
  const say=text=>status.textContent=text;
  const errors={
    setup:"A conexão com o Google ainda precisa ser configurada.",
    expired:"Sua conexão expirou. Conecte a conta de novo.",
    forbidden:"O site não conseguiu confirmar esta solicitação.",
    busy:"Já tem uma solicitação em andamento. Aguarde um instante.",
    invalid:"Esta seleção expirou ou mudou. Sugira as faixas de novo.",
    quota:"O YouTube atingiu o limite de consultas. Tente novamente mais tarde.",
    channel:"Esta conta precisa ter um canal no YouTube para criar playlists.",
    permission:"O YouTube não autorizou a operação. Confirme as permissões da conta.",
    no_tracks:"Não achei faixas disponíveis para esse estilo. Tente outro.",
    unknown_create:"O YouTube não confirmou a criação. Confira a biblioteca antes de tentar de novo.",
    network:"O YouTube não respondeu. Se você estava criando a playlist, confira a biblioteca antes de repetir."
  };
  async function api(action, data) {
    const url=new URL("./api/youtube",location.href);
    url.searchParams.set("action",action);
    let opts={credentials:"same-origin",cache:"no-store",redirect:"error"};
    if(data!==undefined) opts={...opts,method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)};
    let response, result;
    try {response=await fetch(url,opts);result=await response.json();}
    catch {throw Object.assign(new Error(errors.network),{code:"network"});}
    if(!response.ok)throw Object.assign(new Error(errors[result?.code]||"Não consegui concluir no YouTube."),{code:result?.code});
    return result;
  }
  function update() {
    $("connect").hidden=!configured||connected||!validSeconds(duration);
    $("disconnect").hidden=!connected;
    $("disconnect").disabled=pending;
    suggest.hidden=!connected||!validSeconds(duration);
    suggest.querySelector("button").disabled=pending;
    $("route").textContent=validSeconds(duration)?"Tempo da viagem: "+format(duration):"Calcule o tempo da viagem para começar.";
    create.hidden=!plan;
    updateTotal();
  }
  function picked() {return plan ? [...tracks.querySelectorAll("input:checked")].map(c=>plan.tracks[Number(c.value)]).filter(Boolean) : [];}
  function updateTotal() {
    const chosen=picked(), total=chosen.reduce((sum,v)=>sum+v.seconds,0);
    $("total").textContent=chosen.length?chosen.length+" faixa(s) · "+format(total)+(total<duration-180?" · A seleção é mais curta que a viagem.":""):"Marque pelo menos uma faixa.";
    create.querySelector("button").disabled=pending||!chosen.length;
  }
  function resetPlan() {plan=null;tracks.replaceChildren();$("result").hidden=true;update();}
  document.addEventListener("trilhe-route",e=>{
    duration=Math.round(e.detail.seconds);
    generation++;
    resetPlan();
  });
  // Clear the previous duration when the calculator input changes, rather than silently using a stale route.
  document.getElementById("form-travel").addEventListener("input",e=>{
    if(e.target.matches("input,select") && duration){
      duration=0;generation++;resetPlan();
    }
  });
  $("connect").addEventListener("click",()=>{
    try {sessionStorage.setItem(cacheKey,String(duration));} catch {}
  });
  $("disconnect").addEventListener("click",async()=>{
    try {await api("disconnect",{});connected=false;resetPlan();say("Conta desconectada deste navegador.");}
    catch(e){say(e.message);}
  });
  function error(e) {
    if(e.code==="expired"){connected=false;resetPlan();}
    say(e.message);
  }
  suggest.addEventListener("submit",async e=>{
    e.preventDefault();
    if(pending||!connected||!validSeconds(duration))return;
    const run=generation;
    pending=true;resetPlan();say("Buscando faixas…");
    try {
      const data=await api("suggest",{seconds:duration,style:$("style").value});
      if(run!==generation){say("O trajeto mudou. Confirme o novo tempo antes de sugerir faixas.");return;}
      plan=data;
      plan.tracks.forEach((track,i)=>{
        const label=document.createElement("label"), box=document.createElement("input"), name=document.createElement("span");
        box.type="checkbox";box.checked=true;box.value=String(i);
        name.textContent=track.title+" · "+track.channel+" · "+Math.floor(track.seconds/60)+":"+String(track.seconds%60).padStart(2,"0");
        label.append(box,name);tracks.append(label);
      });
      say("Sugestão pronta. Revise as faixas antes de criar a playlist.");
    } catch(e){error(e);}
    finally{pending=false;update();}
  });
  tracks.addEventListener("input",updateTotal);
  create.addEventListener("submit",async e=>{
    e.preventDefault();
    const chosen=picked();
    if(pending||!plan||!chosen.length||!create.reportValidity())return;
    pending=true;update();say("Criando e adicionando as faixas. Não feche esta página.");
    try {
      const data=await api("create",{title:$("name").value,plan:plan.plan,ids:chosen.map(t=>t.id)});
      const urls=[["open",data.playlistUrl,"music.youtube.com"],["youtube-open",data.youtubeUrl,"www.youtube.com"]];
      for (const [id,value,host] of urls) {
        const target=new URL(value);
        if(target.protocol!=="https:"||target.hostname!==host||target.pathname!=="/playlist"||!target.searchParams.has("list")) throw new Error(errors.unknown_create);
        const link=id==="open"?$(id):document.getElementById(id);
        link.href=target.href;
      }
      $("result-title").textContent=data.added===data.requested?"Playlist privada criada":"Playlist criada com menos faixas";
      $("result-detail").textContent=data.added+" de "+data.requested+" faixas adicionadas."+(data.stopped?" Não é preciso criar outra playlist para conferir esta.":"");
      plan=null;tracks.replaceChildren();$("result").hidden=false;say("");
    } catch(e){
      if(["network","unknown_create"].includes(e.code)){plan=null;tracks.replaceChildren();}
      error(e);
    } finally{pending=false;update();}
  });
  update();
  api("status").then(data=>{
    configured=data.configured;connected=data.connected;
    const callbackNotice={failed:"Não deu para conectar a conta do YouTube.",cancelled:"A autorização foi cancelada ou expirou.",connected:"Conta do YouTube conectada."};
    say(callbackNotice[callback]||(!configured?"Integração aguardando configuração do Google.":connected?"Conta do YouTube conectada.":"Conecte sua conta depois de calcular a viagem."));
  }).catch(()=>say("O cálculo da rota funciona, mas a conexão com o YouTube não está disponível aqui.")).finally(update);
})();
