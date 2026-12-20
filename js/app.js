document.addEventListener("DOMContentLoaded",()=>{
const hostName=window.location.hostname||"localhost";
const privateNotes=[];
let clientId=window.crypto?.randomUUID?.();
try{
  if(clientId){
    clientId=sessionStorage.getItem("vw-session")||clientId;
    sessionStorage.setItem("vw-session",clientId);
  }
}catch{}
const local=["localhost","127.0.0.1"].includes(hostName);
const address=window.VOCAL_WALLS_API_BASE || (local ? "http://127.0.0.1:4000" : "");
const apiCandidates=[];
if(address) {
  try{
    const u=new URL(address);
    if(u.protocol==="https:" || (local && u.protocol==="http:" && ["localhost","127.0.0.1"].includes(u.hostname))) apiCandidates.push(u.origin);
  }catch{}
}
const apiBase=apiCandidates[0];
function resolveAudio(note){
  if(!note.audioUrl)return null;
  if(String(note.id).startsWith("private_") && note.audioUrl.startsWith("blob:")) return note.audioUrl;
  if(!apiBase)return null;
  try{
    const u=new URL(note.audioUrl,apiBase);
    if(u.pathname.startsWith("/uploads/")) return apiBase+u.pathname;
  }catch{}
  return null;
}
const POLL_MS=8000,HB_MS=6000;
let mode="archive",notes=[],current=null,apiOnline=false,offlineToast=false,onlineToast=false,liveTimer=null;
let marks=[];
const votes={},reports=new Set();
const pos={lat:48.8566,lng:2.3522},composerPos={lat:48.8566,lng:2.3522};
const geo={capturedAt:null,accuracy:null};
let geoMode="gps",userMarker=null,pinMarker=null,pinChosen=false;
const clip={mic:null,rec:null,chunks:[],blob:null,mime:"",on:false};
const live={id:null,mic:null,rec:null,hb:null,q:Promise.resolve()};

const $=(id)=>document.getElementById(id);
const toast=(m,t="info")=>{const c=$("toast-container");if(!c)return;const e=document.createElement("div");e.className=`toast ${t}`;e.innerHTML=`<span>${t==="success"?"OK":t==="live"?"LIVE":"INFO"}</span> ${m}`;c.appendChild(e);setTimeout(()=>{e.style.opacity="0";setTimeout(()=>e.remove(),250);},3000);};
const setApi=(ok,silent=false)=>{apiOnline=ok;$("network-hint").hidden=ok;if(ok){offlineToast=false;if(!onlineToast&&!silent){toast("Backend connecte","success");onlineToast=true;}}else{onlineToast=false;if(!offlineToast&&!silent){toast("Backend indisponible","info");offlineToast=true;}}};
async function req(path,opt={}){
  if(!apiBase)throw new Error("Service distant non configuré");
  const o={method:opt.method||"GET",headers:{...opt.headers},cache:"no-store",redirect:"error"};
  if(clientId)o.headers["x-client-id"]=clientId;
  if(opt.body!==undefined){
    if(opt.body instanceof FormData)o.body=opt.body;
    else{o.headers["content-type"]="application/json";o.body=JSON.stringify(opt.body);}
  }
  const ctrl=new AbortController();
  const timeout=setTimeout(()=>ctrl.abort(),opt.body instanceof FormData?30000:10000);
  try{
    const r=await fetch(apiBase+path,{...o,signal:ctrl.signal});
    const p=await r.json();
    if(!r.ok||p.ok!==true) throw Object.assign(new Error(p.error||"Service indisponible"),{status:r.status});
    return p.data;
  }catch(error){
    if(error.status)throw error;
    throw Object.assign(new Error("Serveur indisponible. Réessaie dans un instant."),{network:true});
  }finally{clearTimeout(timeout);}
}
const nrm=(n)=>({id:n.id||`local_${Date.now()}`,title:n.title||"Note",description:n.description||"",category:n.category||"Communaute",icon:n.icon||"A",type:n.type||"story",author:n.author||"Anonyme",duration:Number.isFinite(+n.duration)?Math.max(5,+n.duration):120,isLive:!!n.isLive,isStream:!!n.isStream,streamActive:!!n.streamActive,lat:Number.isFinite(+n.lat)?+n.lat:null,lng:Number.isFinite(+n.lng)?+n.lng:null,likes:Number.isFinite(+n.likes)?+n.likes:0,downvotes:Number.isFinite(+n.downvotes)?+n.downvotes:0,reports:Number.isFinite(+n.reports)?+n.reports:0,plays:Number.isFinite(+n.plays)?+n.plays:0,listeners:Number.isFinite(+n.listeners)?+n.listeners:0,audioUrl:resolveAudio(n)});
const upsert=(u)=>{const m=nrm(u);notes=[m,...notes.filter(x=>x.id!==m.id)];return m;};
const score=(n)=>n.likes-n.downvotes-n.reports*2;
const status=(n)=>n.reports>=4||score(n)<=-10?{t:"Contenu sous revue",c:"critical"}:n.reports>=2||score(n)<20?{t:"Visibilite reduite",c:"warning"}:{t:"Contenu normal",c:"ok"};
const ftime=(s)=>{const v=Math.max(0,Math.round(+s||0));return`${Math.floor(v/60)}:${String(v%60).padStart(2,"0")}`;};

const map=L.map("map",{zoomControl:false,attributionControl:false}).setView([pos.lat,pos.lng],16);
L.tileLayer("https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png",{maxZoom:20}).addTo(map);
const layer=L.layerGroup().addTo(map);
const userIcon=L.divIcon({className:"user-marker",html:'<div style="width:14px;height:14px;background:#3742fa;border:2px solid #fff;border-radius:50%;box-shadow:0 0 10px #3742fa"></div>',iconSize:[14,14]});
const pinIcon=L.divIcon({className:"user-marker",html:'<div style="width:16px;height:16px;background:#ff4757;border:2px solid #fff;border-radius:50%;box-shadow:0 0 14px #ff4757"></div>',iconSize:[16,16]});
const zone=(a,b)=>{const e=$("h3-cell");if(e)e.textContent=`Zone: ${a.toFixed(3)}, ${b.toFixed(3)}`;};
const compPos=()=>{const e=$("composer-location-text");if(e)e.textContent=`Position: ${composerPos.lat.toFixed(5)}, ${composerPos.lng.toFixed(5)}`;};
const setGeo=(lat,lng,accuracy=null,capturedAt=Date.now())=>{pos.lat=lat;pos.lng=lng;if(geoMode==="gps"){composerPos.lat=lat;composerPos.lng=lng;}geo.accuracy=Number.isFinite(+accuracy)?+accuracy:null;geo.capturedAt=Number.isFinite(+capturedAt)?+capturedAt:Date.now();compPos();zone(lat,lng);};
const renderUser=()=>{if(userMarker)userMarker.remove();userMarker=L.marker([pos.lat,pos.lng],{icon:userIcon}).addTo(map);};
const setPin=(lat,lng,centerMap=false)=>{composerPos.lat=lat;composerPos.lng=lng;pinChosen=true;compPos();if(centerMap)map.setView([lat,lng],16);if(pinMarker)pinMarker.remove();pinMarker=L.marker([lat,lng],{icon:pinIcon,draggable:false}).addTo(map);};
const clearPin=()=>{if(pinMarker){pinMarker.remove();pinMarker=null;}pinChosen=false;};
const geoMsg=(err)=>{if(!err)return"Position GPS indisponible";if(err.code===1)return"Autorisez la geolocalisation pour publier.";if(err.code===2)return"Position GPS indisponible (signal).";if(err.code===3)return"Position GPS timeout.";return"Position GPS indisponible";};
async function captureGps({setView=false}={}){if(!navigator.geolocation){throw new Error("Geolocalisation non supportee");}const p=await new Promise((resolve,reject)=>{navigator.geolocation.getCurrentPosition(resolve,reject,{enableHighAccuracy:true,timeout:12000,maximumAge:0});});const lat=p.coords.latitude,lng=p.coords.longitude,acc=p.coords.accuracy,ts=p.timestamp||Date.now();setGeo(lat,lng,acc,ts);if(setView)map.setView([lat,lng],16);return{lat,lng,acc,ts};}
map.locate({setView:true,maxZoom:16});
map.on("locationfound",(ev)=>{setGeo(ev.latlng.lat,ev.latlng.lng,ev.accuracy,Date.now());renderUser();if(!pinChosen)setPin(ev.latlng.lat,ev.latlng.lng,false);$("location-name").textContent="Votre position";});
map.on("locationerror",()=>{const c=map.getCenter();$("location-name").textContent="Paris centre";zone(c.lat,c.lng);if(!pinChosen)setPin(c.lat,c.lng,false);compPos();});
map.on("click",(ev)=>{if(geoMode!=="pin")return;setPin(ev.latlng.lat,ev.latlng.lng,false);toast("Pin place sur la carte","success");});
map.on("moveend",()=>{const c=map.getCenter();zone(c.lat,c.lng);refresh();});

const modeLabel=$("mode-label"),modeBtn=$("mode-toggle");
const modeUI=(fb=false)=>{if(mode==="live"){modeLabel.textContent="LIVE";modeLabel.classList.add("live");if(fb)toast("Mode live","live");}else{modeLabel.textContent="Archive";modeLabel.classList.remove("live");if(fb)toast("Mode archive","info");}};
if(modeBtn)modeBtn.addEventListener("click",()=>{mode=mode==="archive"?"live":"archive";modeUI(true);refresh();void load(false);});

const modal=$("audio-modal"),mClose=$("modal-close"),mTitle=$("modal-title"),mAuthor=$("modal-author"),mCat=$("modal-category"),mIcon=$("modal-icon"),mLive=$("modal-live"),mDesc=$("modal-description"),mAudio=$("modal-audio"),mNoAudio=$("modal-audio-empty"),mLikes=$("modal-likes"),mPlays=$("modal-plays"),mTime=$("modal-time"),mScore=$("modal-score"),mDown=$("modal-downvotes"),mRep=$("modal-reports"),mStatus=$("modal-status");
const bLike=$("btn-like"),bDis=$("btn-dislike"),bShare=$("btn-share"),bRep=$("btn-report");
function wave(l){const cv=$("waveform");if(!cv)return;const x=cv.getContext("2d");x.clearRect(0,0,cv.width,cv.height);const c=l?"#ff4757":"#ff6b81";for(let i=0;i<34;i++){const h=Math.random()*35+8,y=(cv.height-h)/2,b=cv.width/34;x.fillStyle=i<12?c:`${c}55`;x.fillRect(i*b+1,y,b-2,h);}}
function voteUI(){if(!current)return;const v=votes[current.id],r=reports.has(current.id);bLike.textContent=v==="like"?"Like OK":"Like";bDis.textContent=v==="dislike"?"Downvote OK":"Downvote";bLike.classList.toggle("active",v==="like");bDis.classList.toggle("active",v==="dislike");bLike.disabled=!!v;bDis.disabled=!!v;bRep.disabled=r;bRep.textContent=r?"Signale":"Reporter ce contenu";}
let follow=null,queued=null,loadingAudio=false;
function setAudio(url,resume){
  queued=null;loadingAudio=true;
  mAudio.src=url;mAudio.load();
  if(resume)mAudio.play().catch(()=>{follow=null;});
}
mAudio.addEventListener("loadedmetadata",()=>{loadingAudio=false;});
mAudio.addEventListener("playing",()=>{loadingAudio=false;if(current?.streamActive)follow=current.id;});
mAudio.addEventListener("pause",()=>{if(!mAudio.ended&&!loadingAudio)follow=null;});
mAudio.addEventListener("ended",()=>{if(queued&&follow===current?.id)setAudio(queued,true);});
function drawModal(n){mTitle.textContent=n.title;mAuthor.textContent=`Par ${n.author}`;mCat.textContent=n.category;mIcon.textContent=n.icon;mDesc.textContent=n.description||"Aucune description.";mLikes.textContent=String(n.likes);mPlays.textContent=String(n.plays);mTime.textContent=`0:00 / ${ftime(n.duration)}`;mScore.textContent=String(score(n));mDown.textContent=String(n.downvotes);mRep.textContent=String(n.reports);const s=status(n);mStatus.textContent=s.t;mStatus.classList.remove("ok","warning","critical");mStatus.classList.add(s.c);if(n.isLive){mLive.classList.remove("hidden");mLive.textContent=n.streamActive?"En direct · léger décalage":"En direct";}else mLive.classList.add("hidden");if(n.audioUrl){if((mAudio.getAttribute("src")||"")!==n.audioUrl){const resume=follow && n.isStream && n.id===follow;
if(resume && n.streamActive && !mAudio.paused && !mAudio.ended) queued=n.audioUrl;
else setAudio(n.audioUrl,resume);}mAudio.classList.remove("hidden");mNoAudio.classList.add("hidden");}else{mAudio.pause();mAudio.removeAttribute("src");mAudio.load();mAudio.classList.add("hidden");mNoAudio.classList.remove("hidden");}wave(n.isLive);voteUI();}
function stopLiveRefresh(){if(liveTimer){clearInterval(liveTimer);liveTimer=null;}}
function startLiveRefresh(id){stopLiveRefresh();let fetching=false;liveTimer=setInterval(async()=>{if(!current||current.id!==id||fetching)return;fetching=true;try{const u=upsert(await req(`/api/notes/${id}`));if(current&&current.id===u.id){current=u;drawModal(u);if(!u.streamActive)stopLiveRefresh();}refresh();}catch(_e){}finally{fetching=false;}},1250);}
async function openModal(n){stopLiveRefresh();follow=queued=null;current=n;drawModal(n);modal.classList.remove("hidden");
const local=n.id.toString().startsWith("private_");
for(const button of [bLike,bDis,bShare,bRep])button.disabled=local;
if(local)return;
try{const p=upsert(await req(`/api/notes/${n.id}/play`,{method:"POST"}));if(current?.id!==n.id)return;current=p;drawModal(p);refresh();}catch(_e){}if(current?.id===n.id&&n.isLive&&n.streamActive)startLiveRefresh(n.id);}
function closeModal(){follow=queued=null;stopLiveRefresh();modal.classList.add("hidden");mAudio.pause();current=null;}
if(mClose)mClose.addEventListener("click",closeModal);
if(modal)modal.addEventListener("click",(e)=>{if(e.target===modal)closeModal();});
async function doVote(type){if(!current)return;if(votes[current.id]){toast("Vote deja enregistre","info");return;}votes[current.id]=type;if(type==="like")current.likes+=1;else current.downvotes+=1;drawModal(current);refresh();try{current=upsert(await req(`/api/notes/${current.id}/votes`,{method:"POST",body:{type}}));drawModal(current);refresh();}catch(_e){toast("Vote local conserve","info");}}
async function doReport(){if(!current)return;if(reports.has(current.id)){toast("Signalement deja envoye","info");return;}reports.add(current.id);current.reports+=1;drawModal(current);refresh();try{current=upsert(await req(`/api/notes/${current.id}/report`,{method:"POST"}));drawModal(current);refresh();}catch(_e){toast("Signalement local conserve","info");}}
if(bLike)bLike.addEventListener("click",()=>void doVote("like"));
if(bDis)bDis.addEventListener("click",()=>void doVote("dislike"));
if(bRep)bRep.addEventListener("click",()=>void doReport());
if(bShare)bShare.addEventListener("click",async()=>{const t=current?`${window.location.href}#note=${encodeURIComponent(current.id)}`:window.location.href;try{if(!navigator.clipboard?.writeText)throw new Error("clip");await navigator.clipboard.writeText(t);toast("Lien copie","success");}catch(_e){toast("Copie impossible","info");}});

const cModal=$("composer-modal"),cClose=$("composer-close"),cTitle=$("composer-title"),cDesc=$("composer-description"),cAuthor=$("composer-author"),cUse=$("composer-use-map"),cGeoGps=$("composer-geo-gps"),cGeoPin=$("composer-geo-pin"),cHint=$("composer-location-hint"),cRec=$("composer-record-toggle"),cRecStatus=$("composer-record-status"),cPub=$("composer-publish"),cStart=$("composer-start-live"),cStop=$("composer-stop-live"),launcher=$("record-btn");
function geoModeUI(){if(cGeoGps)cGeoGps.style.display="inline-block";if(cGeoPin)cGeoPin.style.display="inline-block";if(cGeoGps)cGeoGps.classList.toggle("active",geoMode==="gps");if(cGeoPin)cGeoPin.classList.toggle("active",geoMode==="pin");if(cUse)cUse.textContent=geoMode==="pin"?"Poser pin au centre":"Mettre a jour GPS";if(cHint)cHint.textContent=geoMode==="pin"?"Cliquez sur la carte pour placer votre pin (ou posez-le au centre).":"Votre publication prendra votre position GPS actuelle.";}
const cOpen=()=>{cModal.classList.remove("hidden");geoModeUI();compPos();};
let privateUrl="";
const preview=$("clip-preview"), download=$("clip-download");
function listenLocally(){
  preview.pause();
  if(privateUrl) URL.revokeObjectURL(privateUrl);
  privateUrl="";
  preview.removeAttribute("src"); download.removeAttribute("href");
  $("local-listen").hidden=!clip.blob;
  if(!clip.blob){ preview.load(); return; }
  privateUrl=URL.createObjectURL(clip.blob);
  preview.src=privateUrl;
  download.href=privateUrl;
  download.download="capsule-"+Date.now()+"."+ext(clip.blob.type);
}
const cHide=()=>{
  live.cancel=true;
  if(live.id)void stopLive();
  if(clip.on) void stopRec();
  preview.pause();
  cModal.classList.add("hidden");
};
if(launcher)launcher.addEventListener("click",cOpen);
if(cClose)cClose.addEventListener("click",cHide);
if(cModal)cModal.addEventListener("click",(e)=>{if(e.target===cModal)cHide();});

function pickMime(){const a=["audio/webm;codecs=opus","audio/webm","audio/ogg;codecs=opus","audio/ogg","audio/mp4"];for(const m of a){if(typeof MediaRecorder!=="undefined"&&MediaRecorder.isTypeSupported(m))return m;}return"";}
function recUI(){if(cRec.disabled)return;if(clip.on){cRec.textContent="Arreter enregistrement";cRecStatus.textContent="Enregistrement en cours...";return;}cRec.textContent="Demarrer enregistrement";if(clip.blob){cRecStatus.textContent=`Son pret (${Math.max(1,Math.round(clip.blob.size/1024))} KB)`;}else cRecStatus.textContent="Aucun son enregistre";}
function freeClip(){if(clip.rec&&clip.rec.state!=="inactive")clip.rec.stop();if(clip.mic)clip.mic.getTracks().forEach((t)=>t.stop());clip.rec=null;clip.mic=null;clip.on=false;}
async function startRec(){if(!navigator.mediaDevices?.getUserMedia||typeof MediaRecorder==="undefined"){toast("Micro non supporte","info");return;}if(clip.on)return;try{if(clip.pending)return;
clip.pending=true;
clip.mic=await navigator.mediaDevices.getUserMedia({audio:true});
clip.pending=false;
if(cModal.classList.contains("hidden")){freeClip();return;}
clip.chunks=[];clip.blob=null;listenLocally();clip.mime=pickMime();clip.rec=clip.mime?new MediaRecorder(clip.mic,{mimeType:clip.mime}):new MediaRecorder(clip.mic);clip.rec.ondataavailable=(e)=>{if(e.data&&e.data.size>0)clip.chunks.push(e.data);};clip.rec.onstop=()=>{if(clip.chunks.length>0){const t=clip.mime||clip.chunks[0].type||"audio/webm";clip.blob=new Blob(clip.chunks,{type:t});}clip.chunks=[];if(clip.mic)clip.mic.getTracks().forEach((t)=>t.stop());clip.rec=null;clip.mic=null;clip.on=false;listenLocally();recUI();};clip.rec.start();clip.on=true;recUI();}catch(_e){clip.pending=false;freeClip();toast("Acces micro refuse","info");}}
async function stopRec(){if(!clip.on||!clip.rec)return;clip.rec.stop();}
function clearClip(){clip.blob=null;listenLocally();clip.mime="";recUI();}
if(cRec)cRec.addEventListener("click",()=>{if(clip.on)void stopRec();else void startRec();});
if(cGeoGps)cGeoGps.addEventListener("click",()=>{geoMode="gps";clearPin();geoModeUI();toast("Mode GPS actif","info");});
if(cGeoPin)cGeoPin.addEventListener("click",()=>{geoMode="pin";geoModeUI();if(!pinChosen){const c=map.getCenter();setPin(c.lat,c.lng,false);}toast("Mode pin carte actif","info");});
if(cUse)cUse.addEventListener("click",()=>{if(geoMode==="pin"){const c=map.getCenter();setPin(c.lat,c.lng,true);toast("Pin place au centre","success");return;}void captureGps({setView:true}).then(()=>{toast("Position GPS mise a jour","success");}).catch((err)=>{toast(geoMsg(err),"info");});});

async function prepareComposerPosition(){if(geoMode==="pin"){if(!pinChosen){const c=map.getCenter();setPin(c.lat,c.lng,false);}return true;}try{await captureGps({setView:false});return true;}catch(err){toast(geoMsg(err),"info");return false;}}
function buildPayload(liveMode){const t=cTitle.value.trim(),d=cDesc.value.trim(),a=cAuthor.value.trim()||"Web User";if(!t)return{error:"Titre obligatoire"};if(!Number.isFinite(+composerPos.lat)||!Number.isFinite(+composerPos.lng))return{error:"Position invalide"};const payload={title:t,description:d,author:a,category:liveMode?"Live":"Communaute",icon:liveMode?"LIVE":"AUDIO",type:liveMode?"live":"story",duration:liveMode?180:120,isLive:liveMode,lat:composerPos.lat,lng:composerPos.lng,listeners:0,geoSource:geoMode};if(geoMode==="gps"){if(!geo.capturedAt)return{error:"Position GPS requise"};payload.geoAccuracy=geo.accuracy??-1;payload.geoCapturedAt=new Date(geo.capturedAt).toISOString();}return{value:payload};}
function ext(m){if(!m)return"webm";if(m.includes("ogg"))return"ogg";if(m.includes("mp4")||m.includes("m4a"))return"m4a";if(m.includes("mpeg"))return"mp3";return"webm";}
function form(payload,blob=null,name="clip"){const f=new FormData();Object.entries(payload).forEach(([k,v])=>f.append(k,String(v)));if(blob)f.append("audio",blob,`${name}-${Date.now()}.${ext(blob.type||clip.mime)}`);return f;}
async function publish(){if(!(await prepareComposerPosition()))return;const p=buildPayload(false);if(p.error){toast(p.error,"info");return;}if(!clip.blob){toast("Enregistrez un son avant publication","info");return;}try{const u=upsert(await req("/api/notes",{method:"POST",body:form(p.value,clip.blob,"note")}));refresh();clearClip();cTitle.value="";cDesc.value="";cHide();toast("Capsule publiee","success");await openModal(u);setApi(true,true);}catch(e){toast(e.message||"Publication impossible","info");if(e&&e.network)setApi(false,false);else setApi(true,true);}}
$("pin-private").addEventListener("click",()=>{
  if(!clip.blob || clip.on)return;
  const {lat,lng}=geoMode==="pin" && pinChosen ? composerPos : map.getCenter();
  const note=nrm({id:"private_"+Date.now(),title:cTitle.value.trim()||"Ma capsule",
      description:cDesc.value.trim(),lat,lng,author:"Moi · cet onglet",category:"Privée",
      duration:preview.duration,icon:"AUDIO",audioUrl:URL.createObjectURL(clip.blob)});
  privateNotes.unshift(note);
  mode="archive";modeUI(false);map.setView([lat,lng],map.getZoom());
  cHide();clearClip();cTitle.value="";cDesc.value="";refresh();void openModal(note);
});
if(cPub)cPub.addEventListener("click",()=>void publish());
async function sendChunk(id,blob){if(!blob||blob.size===0)return;const f=new FormData();f.append("audio",blob,`stream-${Date.now()}.${ext(blob.type)}`);const u=upsert(await req(`/api/streams/${id}/audio`,{method:"POST",body:f}));refresh();if(current&&current.id===u.id){current=u;drawModal(u);}}
// Each short recording includes its own container header, including the final segment.
function recordSegment(id){
  const mime=pickMime();
  const rec=live.rec=new MediaRecorder(live.mic,mime?{mimeType:mime}:{});
  const parts=[];
  rec.ondataavailable=e=>{if(e.data?.size)parts.push(e.data);};
  rec.onerror=()=>{toast("Enregistrement interrompu","info");void stopLive();};
  live.finished=new Promise(resolve=>{
    rec.onstop=()=>{
      clearTimeout(live.timer);
      if(parts.length){
        const blob=new Blob(parts,{type:rec.mimeType||parts[0].type});
        if(live.pending<3){
          live.pending++;
          live.q=live.q.then(()=>sendChunk(id,blob)).catch(()=>{
            toast("Un segment du direct n’a pas pu être envoyé","info");
          }).finally(()=>live.pending--);
        }else toast("Réseau trop lent pour le direct","info");
      }
      resolve();
      if(!live.stopping && live.id===id){
        try{recordSegment(id);}catch{void stopLive();}
      }
    };
  });
  try{rec.start();}catch(e){live.finished=null;throw e;}
  live.timer=setTimeout(()=>{if(rec.state==="recording")rec.stop();},5000);
}
function liveUI(){
  const on=!!live.id,busy=on||live.starting||live.stopping;
  cStart.disabled=!!busy;cStop.disabled=!on||!!live.stopping;
  for(const el of [cPub,cRec,cUse,cGeoGps,cGeoPin])if(el)el.disabled=!!busy;
  if(busy)cRecStatus.textContent=live.stopping?"Fin du direct…":on?"Micro actif · diffusion publique":"Connexion au micro…";
  else recUI();
}
function releaseMic(){
  live.mic?.getTracks().forEach(track=>track.stop());
  live.mic=null;
}
async function startLive(){
  if(live.id||live.starting||live.stopping)return;
  if(clip.on||clip.pending||clip.blob){toast("Épingle la capsule en privé ou publie-la avant le direct.","info");return;}
  if(!navigator.mediaDevices?.getUserMedia||typeof MediaRecorder==="undefined"){toast("Direct indisponible sur ce navigateur","info");return;}
  live.starting=true;live.cancel=false;liveUI();
  try{
    if(!(await prepareComposerPosition())||live.cancel)return;
    const p=buildPayload(true);
    if(p.error){toast(p.error,"info");return;}
    live.mic=await navigator.mediaDevices.getUserMedia({audio:true});
    if(live.cancel)return;
    const stream=upsert(await req("/api/streams/start",{method:"POST",body:form(p.value)}));
    live.id=stream.id;live.q=Promise.resolve();live.pending=0;
    if(live.cancel){await stopLive(true);return;}
    recordSegment(stream.id);
    live.mic.getAudioTracks()[0].onended=()=>void stopLive();
    live.hb=setInterval(()=>void req("/api/streams/"+stream.id+"/heartbeat",{method:"POST",body:{}}).then(u=>{
      if(!u.streamActive)void stopLive(true);
    }).catch(()=>{}),HB_MS);
    mode="live";modeUI();refresh();toast("Direct démarré","live");
  }catch(e){
    toast(e.name==="NotAllowedError"?"Micro refusé. Aucun direct lancé.":e.message,"info");
    if(live.id)await stopLive(true);
  }finally{live.starting=false;if(!live.id)releaseMic();liveUI();}
}
async function stopLive(silent=false){
  const id=live.id;
  if(!id||live.stopping)return;
  live.stopping=true;liveUI();
  clearTimeout(live.timer);clearInterval(live.hb);
  if(live.rec?.state==="recording")live.rec.stop();
  releaseMic();
  try{
    await live.finished;await live.q;
    const stopped=upsert(await req("/api/streams/"+id+"/stop",{method:"POST"}));
    if(current?.id===id){current=stopped;drawModal(stopped);}
    if(!silent)toast("Direct terminé","info");
  }catch{if(!silent)toast("Arrêt non confirmé par le serveur","info");}
  finally{live.id=live.rec=live.finished=null;live.stopping=false;liveUI();void load(true);}
}
if(cStart)cStart.addEventListener("click",()=>void startLive());
if(cStop)cStop.addEventListener("click",()=>void stopLive(false));

function icon(n){
  const l = n.isLive;
  const likes = n.likes || 0;
  const neg = (n.downvotes || 0) + ((n.reports || 0) * 2);
  const totalWeight = likes + neg;
  let scale = 1.0;
  let opacity = 1.0;
  if (totalWeight >= 3) {
    const s = likes - neg;
    const ratio = s / totalWeight;
    if (s >= 0) scale = 1.0 + Math.min(ratio * 0.5, 0.5);
    else opacity = Math.max(0.1, 1.0 + (ratio * 1.5));
  }
  const p = l ? "pulse-live" : "";
  const color = l ? "#ff4757" : (opacity < 0.9 ? "#a4b0be" : "#4f7cff");
  const size = l ? 60 : 40;
  const html = '<div style="opacity: ' + opacity + '; display: flex; flex-direction: column; align-items: center; justify-content: center;">' +
      (l ? '<div class="ring ' + p + '" style="position: absolute; width: 40px; height: 40px; border-radius: 20px; border: 3px solid #ff4757; background: transparent;"></div>' : '') +
      '<div style="transform: scale(' + scale + '); display: flex; flex-direction: column; align-items: center; position: relative;">' +
        '<div style="width: 32px; height: 32px; border-radius: 16px; background-color: ' + color + '; border: 2px solid #fff; display: flex; align-items: center; justify-content: center; box-shadow: 0 2px 3px rgba(0,0,0,0.3);">' +
          '<span style="font-size: 16px; line-height: 18px;">🎵</span>' +
        '</div>' +
        '<div style="width: 0; height: 0; border-left: 6px solid transparent; border-right: 6px solid transparent; border-top: 10px solid ' + color + '; margin-top: -2px;"></div>' +
      '</div>' +
    '</div>';
  return L.divIcon({ className: "custom-bubble-mini", html: html, iconSize: [size, size], iconAnchor: [size/2, size] });
}
const clear=()=>{layer.clearLayers();marks=[];};
const close=(c)=>marks.some((m)=>Math.hypot(m.coords[0]-c[0],m.coords[1]-c[1])<0.00028);
function add(n){const b=map.getBounds(),ok=Number.isFinite(n.lat)&&Number.isFinite(n.lng),lat=ok?n.lat:b.getSouth()+Math.random()*(b.getNorth()-b.getSouth()),lng=ok?n.lng:b.getWest()+Math.random()*(b.getEast()-b.getWest());if(close([lat,lng])&&marks.length>4)return;const mk=L.marker([lat,lng],{icon:icon(n)});mk.on("click",()=>void openModal(n));mk.addTo(layer);marks.push({coords:[lat,lng],marker:mk});}
function refresh(){clear();const f=privateNotes.concat(notes).filter((n)=>mode==="live"?n.isLive:!n.isLive),max=mode==="live"?8:12;f.slice(0,max).forEach(add);}

const fallback=[nrm({id:"fallback_archive_1",title:"Capsule locale demo",description:"Backend offline.",category:"Communaute",icon:"AUDIO",type:"story",author:"Demo",duration:120,isLive:false,isStream:false,streamActive:false,lat:48.857,lng:2.353,likes:10,downvotes:1,reports:0,plays:32,listeners:0,audioUrl:null})];
async function load(silent=false){if(!apiCandidates.length){refresh();return;}try{const data=await req(`/api/notes?mode=${mode==="live"?"live":"archive"}`);notes=data.map(nrm);refresh();setApi(true,silent);}catch(_e){if(notes.length===0){notes=fallback.slice();refresh();}setApi(false,silent);}}

function anim(el,s,e,d){const r=e-s,t=performance.now();function u(now){const p=Math.min((now-t)/d,1),q=1-Math.pow(1-p,3),v=Math.floor(s+r*q);el.textContent=`${v.toLocaleString()}${el.dataset.target==="85"?"%":"+"}`;if(p<1)requestAnimationFrame(u);}requestAnimationFrame(u);}
function stats(){const els=document.querySelectorAll(".stat-number");const ob=new IntersectionObserver((en)=>{en.forEach((e)=>{if(!e.isIntersecting)return;anim(e.target,0,parseInt(e.target.dataset.target,10),2000);ob.unobserve(e.target);});},{threshold:.4});els.forEach((x)=>ob.observe(x));}
document.querySelectorAll("a[href^='#']").forEach((a)=>a.addEventListener("click",function(ev){ev.preventDefault();const t=document.querySelector(this.getAttribute("href"));if(t)t.scrollIntoView({behavior:"smooth",block:"start"});}));

modeUI(false);geoModeUI();recUI();liveUI();
if(!apiCandidates.length){
  $("network-hint").hidden=false;
  $("mode-toggle").hidden=true;
  geoMode="pin";geoModeUI();
  $("composer-publish").hidden=true;
  $("composer-start-live").hidden=true;
  $("composer-stop-live").hidden=true;
  $("record-btn").querySelector(".record-text").textContent="Enregistrer";
}compPos();zone(pos.lat,pos.lng);stats();void load(false);setInterval(()=>void load(true),POLL_MS);setTimeout(()=>toast("Cliquez sur une bulle pour ecouter","info"),700);
window.addEventListener("beforeunload",()=>{stopLiveRefresh();if(live.id)void stopLive(true);freeClip();});

const mapFocus=document.getElementById("map-focus");
function expandMap(){
  const expanded=mapFocus.closest(".mockup").classList.toggle("map-focus");
  mapFocus.setAttribute("aria-pressed",String(expanded));
  mapFocus.textContent=expanded?"Réduire":"Agrandir";
  requestAnimationFrame(()=>map.invalidateSize());
}
mapFocus.addEventListener("click",expandMap);
document.addEventListener("keydown",event=>{
  if(event.key!=="Escape") return;
  if(!cModal.classList.contains("hidden")) cClose.click();
  else if(!modal.classList.contains("hidden")) closeModal();
  else if(mapFocus.getAttribute("aria-pressed")==="true") expandMap();
});
});
