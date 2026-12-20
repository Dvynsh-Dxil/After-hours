const socket = io();
const $ = (id) => document.getElementById(id);
const entry = $("entry"), watch = $("watch"), player = $("player"), vimeoBox = $("vimeoBox");
let roomId = "", userName = "Guest", applyingRemote = false, lastRemoteActionAt = 0, remoteTimer = null;

/* ---------- Player adapters: one interface, two kinds of player ---------- */
const html5Adapter = {
  async getTime(){ return player.currentTime; },
  async setTime(t){ player.currentTime = t; },
  async play(){ return player.play(); },
  async pause(){ player.pause(); }
};
let adapter = null;      // whichever player is currently active
let vimeoPlayer = null;  // Vimeo.Player instance (only while a Vimeo video is loaded)

function makeVimeoAdapter(vp){
  return {
    getTime: () => vp.getCurrentTime(),
    setTime: (t) => vp.setCurrentTime(t).catch(() => {}),
    play: () => vp.play(),
    pause: () => vp.pause()
  };
}

/* Ignore events that we caused ourselves while applying a remote action */
function holdRemote(ms = 700){
  applyingRemote = true; lastRemoteActionAt = Date.now();
  clearTimeout(remoteTimer);
  remoteTimer = setTimeout(() => { applyingRemote = false; }, ms);
}
function sendPlayback(action, currentTime){ socket.emit("playback", { action, currentTime }); }

/* ---------- Room entry / UI (unchanged) ---------- */
function makeCode(){ return Math.random().toString(36).slice(2,8).toUpperCase(); }
function enterRoom(code){
  roomId = String(code || "").trim().toUpperCase().replace(/[^A-Z0-9]/g,"").slice(0,12);
  if(!roomId){ alert("Enter a room code first."); return; }
  userName = $("name").value.trim() || "Guest";
  $("roomLabel").textContent = roomId;
  $("footerCode").textContent = roomId;
  entry.classList.add("hidden"); watch.classList.remove("hidden");
  socket.emit("join-room",{roomId,name:userName});
}
$("createBtn").addEventListener("click",()=>enterRoom(makeCode()));
$("joinBtn").addEventListener("click",()=>enterRoom($("roomCode").value));
$("roomCode").addEventListener("keydown",e=>{if(e.key==="Enter")enterRoom($("roomCode").value)});
$("copyBtn").addEventListener("click",async()=>{
  try{await navigator.clipboard.writeText(roomId);$("copyBtn").textContent="Copied!";setTimeout(()=>$("copyBtn").textContent="Copy invite code",1600)}
  catch{prompt("Copy this room code:",roomId)}
});
$("loadBtn").addEventListener("click",()=>{
  const url=$("mediaUrl").value.trim();
  if(!url){alert("Paste a Vimeo link or a direct video URL first.");return}
  try{new URL(url)}catch{alert("Please enter a valid URL.");return}
  socket.emit("set-media",{mediaUrl:url});
});
$("chatForm").addEventListener("submit",e=>{
  e.preventDefault();const value=$("chatInput").value.trim();if(!value)return;
  socket.emit("chat-message",value);$("chatInput").value="";
});

/* ---------- Loading media ---------- */
// Accepts vimeo.com/123456789, vimeo.com/123456789/abcdef1234 (unlisted), player.vimeo.com/video/123456789?h=abcdef1234
function parseVimeo(url){
  try{
    const u = new URL(url);
    if(!/(^|\.)vimeo\.com$/i.test(u.hostname)) return null;
    const m = u.pathname.match(/\/(?:video\/)?(\d+)(?:\/([a-z0-9]+))?/i);
    if(!m) return null;
    return { id: m[1], hash: m[2] || u.searchParams.get("h") || "" };
  }catch{ return null; }
}

function destroyVimeo(){
  if(vimeoPlayer){ vimeoPlayer.destroy().catch(()=>{}); vimeoPlayer = null; }
  vimeoBox.innerHTML = "";
  vimeoBox.style.display = "none";
}

function showHtml5(url){
  destroyVimeo();
  adapter = html5Adapter;
  player.style.display = "block";
  player.src = url; player.load();
}

function showVimeo({ id, hash }){
  // switch the plain <video> off
  adapter = null;
  player.pause(); player.removeAttribute("src"); player.load(); player.style.display = "none";
  destroyVimeo();
  vimeoBox.style.display = "block";

  const vp = new Vimeo.Player(vimeoBox, hash ? { url: `https://vimeo.com/${id}/${hash}` } : { id: Number(id) });
  vimeoPlayer = vp;
  adapter = makeVimeoAdapter(vp);
  const active = () => vp === vimeoPlayer;

  vp.on("play", async () => {
    if(applyingRemote || !active()) return;
    sendPlayback("play", await vp.getCurrentTime());
  });
  vp.on("pause", async () => {
    if(applyingRemote || !active() || Date.now() - lastRemoteActionAt < 500) return;
    sendPlayback("pause", await vp.getCurrentTime());
  });
  vp.on("seeked", async () => {
    if(applyingRemote || !active()) return;
    const [t, paused] = await Promise.all([vp.getCurrentTime(), vp.getPaused()]);
    sendPlayback(paused ? "pause" : "play", t);
  });
  vp.on("error", (e) => addSystem("Vimeo couldn't play this video: " + (e && e.message ? e.message : "it may be private or not allowed to embed on this site.")));
  vp.ready().catch(() => addSystem("Vimeo couldn't load this video. It may be private or not allowed to embed on this site."));
}

function showMedia(url){
  if(!url)return;
  $("mediaUrl").value = url;
  $("emptyPlayer").classList.add("hidden");
  const vimeo = parseVimeo(url);
  if(vimeo) showVimeo(vimeo); else showHtml5(url);
}

function addSystem(text){
  const el=document.createElement("div");el.className="system-message";el.textContent=text;$("messages").appendChild(el);$("messages").scrollTop=$("messages").scrollHeight;
}

/* ---------- Socket events ---------- */
socket.on("room-state", async state=>{
  if(state.mediaUrl)showMedia(state.mediaUrl);
  if(state.playing && state.mediaUrl && adapter){
    holdRemote(1500);
    try{
      await adapter.setTime(state.currentTime || 0);
      await adapter.play();
    }catch{ addSystem("Tap play once to allow playback on this device."); }
  }
});
socket.on("media-changed",showMedia);
socket.on("viewer-count",count=>$("viewerCount").textContent=`${count} ${count===1?"person":"people"} here`);
socket.on("system-message",addSystem);
socket.on("chat-message",({name,message})=>{
  const el=document.createElement("div");el.className="message";
  const who=document.createElement("strong");who.textContent=name;
  const body=document.createElement("span");body.textContent=message;
  el.append(who,body);$("messages").appendChild(el);$("messages").scrollTop=$("messages").scrollHeight;
});
socket.on("sync", async ({action,currentTime})=>{
  if(!adapter) return;
  holdRemote(800);
  try{
    const now = await adapter.getTime();
    if(Number.isFinite(currentTime) && Math.abs(now-currentTime)>1.5) await adapter.setTime(currentTime);
    if(action==="play"){
      try{ await adapter.play(); }
      catch{ addSystem("Tap play once to allow playback on this device."); }
    }else if(action==="pause"){
      await adapter.pause();
    }
  }catch{ /* player not ready yet; next sync will catch up */ }
});

/* ---------- Local events from the plain <video> element ---------- */
const usingHtml5 = () => adapter === html5Adapter;
player.addEventListener("play",()=>{if(usingHtml5() && !applyingRemote)sendPlayback("play",player.currentTime)});
player.addEventListener("pause",()=>{if(usingHtml5() && !applyingRemote && Date.now()-lastRemoteActionAt>500)sendPlayback("pause",player.currentTime)});
player.addEventListener("seeked",()=>{if(usingHtml5() && !applyingRemote)sendPlayback(player.paused?"pause":"play",player.currentTime)});
player.addEventListener("error",()=>{if(usingHtml5())addSystem("This video could not be played. Check that the URL is a direct, accessible video file and allows browser playback.")});
