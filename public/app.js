const socket = io();
const $ = (id) => document.getElementById(id);
const entry = $("entry"), watch = $("watch"), player = $("player");
let roomId = "", userName = "Guest", applyingRemote = false, lastRemoteActionAt = 0;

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
  if(!url){alert("Paste a direct video URL first.");return}
  try{new URL(url)}catch{alert("Please enter a valid URL.");return}
  socket.emit("set-media",{mediaUrl:url});
});
$("chatForm").addEventListener("submit",e=>{
  e.preventDefault();const value=$("chatInput").value.trim();if(!value)return;
  socket.emit("chat-message",value);$("chatInput").value="";
});
function showMedia(url){
  if(!url)return;
  $("mediaUrl").value=url;
  $("emptyPlayer").classList.add("hidden");
  player.style.display="block";
  player.src=url;player.load();
}
function addSystem(text){
  const el=document.createElement("div");el.className="system-message";el.textContent=text;$("messages").appendChild(el);$("messages").scrollTop=$("messages").scrollHeight;
}
socket.on("room-state",state=>{
  if(state.mediaUrl)showMedia(state.mediaUrl);
  if(state.playing && state.mediaUrl){player.currentTime=state.currentTime||0;player.play().catch(()=>{});}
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
socket.on("sync",async({action,currentTime})=>{
  applyingRemote=true;lastRemoteActionAt=Date.now();
  if(Number.isFinite(currentTime) && Math.abs(player.currentTime-currentTime)>1.5)player.currentTime=currentTime;
  if(action==="play"){try{await player.play()}catch{addSystem("Tap play once to allow playback on this device.")}}
  else if(action==="pause")player.pause();
  setTimeout(()=>applyingRemote=false,350);
});
player.addEventListener("play",()=>{if(!applyingRemote)socket.emit("playback",{action:"play",currentTime:player.currentTime})});
player.addEventListener("pause",()=>{if(!applyingRemote && Date.now()-lastRemoteActionAt>500)socket.emit("playback",{action:"pause",currentTime:player.currentTime})});
player.addEventListener("seeked",()=>{if(!applyingRemote)socket.emit("playback",{action:player.paused?"pause":"play",currentTime:player.currentTime})});
player.addEventListener("error",()=>addSystem("This video could not be played. Check that the URL is a direct, accessible video file and allows browser playback."));
