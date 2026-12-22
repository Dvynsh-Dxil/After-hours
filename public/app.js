const socket = io();
const $ = (id) => document.getElementById(id);
const entry = $("entry"), watch = $("watch"), player = $("player"), vimeoBox = $("vimeoBox"), ytBox = $("ytBox");
let roomId = "", userName = "Guest", applyingRemote = false, lastRemoteActionAt = 0, remoteTimer = null;

/* ---------- Player adapters: one interface, three kinds of player ---------- */
const html5Adapter = {
  async getTime(){ return player.currentTime; },
  async setTime(t){ player.currentTime = t; },
  async play(){ return player.play(); },
  async pause(){ player.pause(); }
};
let adapter = null;      // whichever player is currently active
let vimeoPlayer = null;  // Vimeo.Player instance (only while a Vimeo video is loaded)
let ytPlayer = null;     // YT.Player instance (only while a YouTube video is loaded)
let ytTimer = null;

function makeVimeoAdapter(vp){
  return {
    getTime: () => vp.getCurrentTime(),
    setTime: (t) => vp.setCurrentTime(t).catch(() => {}),
    play: () => vp.play(),
    pause: () => vp.pause()
  };
}
function makeYoutubeAdapter(ready){
  // every call waits until the YouTube player is ready
  const run = (fn) => ready.then(fn);
  return {
    getTime: () => run(yp => yp.getCurrentTime()),
    setTime: (t) => run(yp => yp.seekTo(t, true)),
    play: () => run(yp => yp.playVideo()),
    pause: () => run(yp => yp.pauseVideo())
  };
}

/* Ignore events that we caused ourselves while applying a remote action */
function holdRemote(ms = 700){
  applyingRemote = true; lastRemoteActionAt = Date.now();
  clearTimeout(remoteTimer);
  remoteTimer = setTimeout(() => { applyingRemote = false; }, ms);
}
function sendPlayback(action, currentTime){ socket.emit("playback", { action, currentTime }); }

/* ---------- Room entry / UI ---------- */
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
  if(!url){alert("Paste a YouTube, Vimeo or direct video link first.");return}
  try{new URL(url)}catch{alert("Please enter a valid URL.");return}
  socket.emit("set-media",{mediaUrl:url});
});
$("chatForm").addEventListener("submit",e=>{
  e.preventDefault();const value=$("chatInput").value.trim();if(!value)return;
  socket.emit("chat-message",value);$("chatInput").value="";
});

/* ---------- URL parsing ---------- */
// vimeo.com/123456789, vimeo.com/123456789/abcdef1234 (unlisted), player.vimeo.com/video/123456789?h=abcdef1234
function parseVimeo(url){
  try{
    const u = new URL(url);
    if(!/(^|\.)vimeo\.com$/i.test(u.hostname)) return null;
    const m = u.pathname.match(/\/(?:video\/)?(\d+)(?:\/([a-z0-9]+))?/i);
    if(!m) return null;
    return { id: m[1], hash: m[2] || u.searchParams.get("h") || "" };
  }catch{ return null; }
}
// youtube.com/watch?v=ID, youtu.be/ID, youtube.com/embed/ID, /shorts/ID, /live/ID
function parseYoutube(url){
  try{
    const u = new URL(url);
    const host = u.hostname.replace(/^www\.|^m\.|^music\./i, "").toLowerCase();
    let id = "";
    if(host === "youtu.be") id = u.pathname.slice(1).split("/")[0];
    else if(host === "youtube.com" || host === "youtube-nocookie.com"){
      if(u.pathname === "/watch") id = u.searchParams.get("v") || "";
      else { const m = u.pathname.match(/^\/(?:embed|shorts|live|v)\/([\w-]{11})/); if(m) id = m[1]; }
    } else return null;
    return /^[\w-]{11}$/.test(id) ? { id } : null;
  }catch{ return null; }
}

/* ---------- Cleaning up whichever embed was showing ---------- */
function destroyVimeo(){
  if(vimeoPlayer){ vimeoPlayer.destroy().catch(()=>{}); vimeoPlayer = null; }
  vimeoBox.innerHTML = "";
  vimeoBox.style.display = "none";
}
function destroyYoutube(){
  clearInterval(ytTimer); ytTimer = null;
  if(ytPlayer){ try{ ytPlayer.destroy(); }catch{} ytPlayer = null; }
  ytBox.innerHTML = "";
  ytBox.style.display = "none";
}
function hideHtml5(){
  player.pause(); player.removeAttribute("src"); player.load(); player.style.display = "none";
}

/* ---------- Plain MP4 / WebM ---------- */
function showHtml5(url){
  destroyVimeo(); destroyYoutube();
  adapter = html5Adapter;
  player.style.display = "block";
  player.src = url; player.load();
}

/* ---------- Vimeo ---------- */
function showVimeo({ id, hash }){
  adapter = null;
  hideHtml5(); destroyVimeo(); destroyYoutube();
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

/* ---------- YouTube ---------- */
let ytApiPromise = null;
function loadYoutubeApi(){
  if(ytApiPromise) return ytApiPromise;
  ytApiPromise = new Promise((resolve, reject) => {
    if(window.YT && window.YT.Player) return resolve();
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { if(prev) prev(); resolve(); };
    const s = document.createElement("script");
    s.src = "https://www.youtube.com/iframe_api";
    s.onerror = () => { ytApiPromise = null; reject(new Error("blocked")); };
    document.head.appendChild(s);
  });
  return ytApiPromise;
}

function showYoutube({ id }){
  adapter = null;
  hideHtml5(); destroyVimeo(); destroyYoutube();
  ytBox.style.display = "block";
  const holder = document.createElement("div");
  ytBox.appendChild(holder);

  let resolveReady, rejectReady;
  const ready = new Promise((res, rej) => { resolveReady = res; rejectReady = rej; });
  ready.catch(() => {}); // errors are reported to the room chat below
  adapter = makeYoutubeAdapter(ready);

  let yp = null;
  const active = () => yp && yp === ytPlayer;
  let last = { t: 0, at: Date.now(), playing: false };

  loadYoutubeApi().then(() => {
    // the user may have switched videos while the API was loading
    if(!ytBox.contains(holder)) return;
    yp = new YT.Player(holder, {
      videoId: id,
      width: "100%", height: "100%",
      playerVars: { playsinline: 1, rel: 0, modestbranding: 1 },
      events: {
        onReady: () => { ytPlayer = yp; resolveReady(yp); startWatch(); },
        onStateChange: (e) => {
          if(!active()) return;
          const t = yp.getCurrentTime();
          const playing = e.data === 1;
          if(e.data === 1 || e.data === 2) last = { t, at: Date.now(), playing };
          if(applyingRemote) return;
          if(e.data === 1) sendPlayback("play", t);
          else if(e.data === 2 && Date.now() - lastRemoteActionAt > 500) sendPlayback("pause", t);
        },
        onError: (e) => {
          const code = e.data;
          const msg = (code === 101 || code === 150) ? "the owner doesn't allow this video to be embedded on other sites."
            : (code === 100) ? "it was removed or is private."
            : "the link may be invalid.";
          addSystem("YouTube couldn't play this video: " + msg);
        }
      }
    });
  }).catch(() => {
    rejectReady();
    addSystem("Couldn't load YouTube's player. An ad blocker or network setting may be blocking youtube.com.");
  });

  // YouTube has no "seeked" event, so watch for the playback time jumping unexpectedly
  function startWatch(){
    clearInterval(ytTimer);
    ytTimer = setInterval(() => {
      if(!active()) return;
      const state = yp.getPlayerState();
      const t = yp.getCurrentTime(), now = Date.now();
      const playing = state === 1 || (state === 3 && last.playing);
      const expected = last.playing ? last.t + (now - last.at) / 1000 : last.t;
      const jumped = Math.abs(t - expected) > 1.5 && (state === 1 || state === 2 || state === 3);
      last = { t, at: now, playing };
      if(jumped && !applyingRemote) sendPlayback(playing ? "play" : "pause", t);
    }, 500);
  }
}

/* ---------- Choosing which player to use ---------- */
function showMedia(url){
  if(!url)return;
  $("mediaUrl").value = url;
  $("emptyPlayer").classList.add("hidden");
  const yt = parseYoutube(url), vimeo = parseVimeo(url);
  if(yt) showYoutube(yt);
  else if(vimeo) showVimeo(vimeo);
  else showHtml5(url);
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
