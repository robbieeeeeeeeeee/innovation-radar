/* GitHub Pages 兼容层：页面里没有 claude 数据库时，用它提供「我的笔记」的读写。
   笔记来源：快照里的 notes（来自协作版数据库） + 本浏览器 localStorage 的改动 + 仓库 notes-sync 分支上的加密改动文件。
   开启同步（填 GitHub token）后，改动加密写到 notes-sync 分支的 notes/gh_notes.enc.json，每日任务并回协作版数据库。 */
(function(){
"use strict";
if(window.claude&&window.claude.use) return;
var REPO="robbieeeeeeeeeee/innovation-radar", BRANCH="notes-sync", PATH="notes/gh_notes.enc.json";
var LS="radar_gh_notes_v1", TK="radar_gh_token";
function lsGet(k){try{return localStorage.getItem(k)}catch(_){return null}}
function lsSet(k,v){try{localStorage.setItem(k,v);return true}catch(_){return false}}
function lsDel(k){try{localStorage.removeItem(k)}catch(_){}}
var snapCache=null;
function snap(){if(snapCache)return snapCache;var el=document.getElementById("snapshot");if(!el)return {};try{snapCache=JSON.parse(el.textContent)||{}}catch(_){snapCache={}}return snapCache}
function b64e(buf){var a=new Uint8Array(buf),s="";for(var i=0;i<a.length;i+=0x8000)s+=String.fromCharCode.apply(null,a.subarray(i,i+0x8000));return btoa(s)}
function b64d(s){return Uint8Array.from(atob(s),function(c){return c.charCodeAt(0)})}
function pw(){try{return sessionStorage.getItem("radar_pw_s")||localStorage.getItem("radar_pw")}catch(_){return null}}
async function deriveKey(pass,salt,iter){
  var base=await crypto.subtle.importKey("raw",new TextEncoder().encode(pass),"PBKDF2",false,["deriveKey"]);
  return crypto.subtle.deriveKey({name:"PBKDF2",salt:salt,iterations:iter,hash:"SHA-256"},base,{name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
}
var keyCache={}, encSalt=null;
function keyFor(saltB64,iter){
  var p=pw(); if(!p) throw new Error("nopw");
  var k=saltB64+":"+iter;
  if(!keyCache[k]) keyCache[k]=deriveKey(p,b64d(saltB64),iter).catch(function(e){delete keyCache[k];throw e});
  return keyCache[k];
}
async function enc(obj){
  var n=600000; if(!encSalt) encSalt=b64e(crypto.getRandomValues(new Uint8Array(16)));
  var key=await keyFor(encSalt,n), iv=crypto.getRandomValues(new Uint8Array(12));
  var ct=await crypto.subtle.encrypt({name:"AES-GCM",iv:iv},key,new TextEncoder().encode(JSON.stringify(obj)));
  return JSON.stringify({s:encSalt,i:b64e(iv),n:n,d:b64e(ct)});
}
async function dec(txt){
  var E=JSON.parse(txt), key=await keyFor(E.s,E.n);
  var buf=await crypto.subtle.decrypt({name:"AES-GCM",iv:b64d(E.i)},key,b64d(E.d));
  return JSON.parse(new TextDecoder().decode(buf));
}
function ts(x){return String(x&&x.updated_at||"")}
function newer(a,b){return ts(a)>ts(b)}
function rid(){var c="abcdefghijklmnopqrstuvwxyz0123456789",a=crypto.getRandomValues(new Uint8Array(20)),s="";for(var i=0;i<a.length;i++)s+=c[a[i]%36];return s}

var local={}; try{local=JSON.parse(lsGet(LS)||"{}")||{}}catch(_){local={}}
var remote={}, remoteSha=null, listeners=[];
function saveLocal(){return lsSet(LS,JSON.stringify(local))}
function baseMap(){var m=new Map();(snap().notes||[]).forEach(function(n){if(n&&n._id){var d=Object.assign({},n);delete d._id;m.set(n._id,d)}});return m}
function prune(){var b=baseMap(),ch=false;Object.keys(local).forEach(function(id){var l=local[id];if(!l.deleted&&b.has(id)&&!newer(l,b.get(id))){delete local[id];ch=true}});if(ch)saveLocal()}
function mergedDocs(){
  var out=baseMap();
  [remote,local].forEach(function(ov){Object.keys(ov).forEach(function(id){var e=ov[id],cur=out.get(id);if(!cur||!newer(cur,e))out.set(id,e)})});
  var docs=[];out.forEach(function(d,id){if(!d.deleted)docs.push({id:id,data:function(){return Object.assign({},d)}})});
  return docs;
}
function emit(){var s={metadata:{fromCache:false},docs:mergedDocs()};listeners.slice().forEach(function(f){try{f(s)}catch(_){}})}

/* GitHub 同步 */
function token(){return lsGet(TK)}
var syncState=["",""];
function hm(){var d=new Date();return String(d.getHours()).padStart(2,"0")+":"+String(d.getMinutes()).padStart(2,"0")}
function setSync(cls,text){syncState=[cls,text];var el=document.getElementById("ghsync");if(el){el.className="nsave "+cls;el.textContent=text}}
function api(method,body){
  var url="https://api.github.com/repos/"+REPO+"/contents/"+PATH+(method==="GET"?"?ref="+BRANCH+"&t="+Date.now():"");
  return fetch(url,{method:method,cache:"no-store",headers:{"Authorization":"Bearer "+token(),"Accept":"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28"},body:body?JSON.stringify(body):undefined});
}
async function pull(){
  var r=await api("GET");
  if(r.status===404){remoteSha=null;remote={};return}
  if(!r.ok){var e=new Error("http");e.status=r.status;throw e}
  var j=await r.json(); remoteSha=j.sha;
  remote=((await dec(atob(String(j.content||"").replace(/\s/g,""))))||{}).notes||{};
}
function errText(e){
  if(e&&e.message==="nopw") return "同步暂停：请重新输入页面密码后再试";
  var s=e&&e.status;
  if(s===401) return "同步失败：token 无效或已过期，点「同步设置」重新填写";
  if(s===403||s===404) return "同步失败：token 没有这个仓库的写权限";
  if(e&&e.name==="OperationError") return "同步失败：仓库里的笔记文件解不开，可能是密码改过";
  return "同步失败：连不上 GitHub（公司网络可能拦了 api.github.com），笔记仍保存在本浏览器";
}
var pushTimer=null,pushing=false,pushAgain=false;
function schedulePush(delay){
  if(!token()){setSync("","");return}
  clearTimeout(pushTimer); setSync("busy","有改动待同步");
  pushTimer=setTimeout(push,delay==null?8000:delay);
}
async function push(){
  clearTimeout(pushTimer);
  if(!token()) return;
  if(pushing){pushAgain=true;return}
  pushing=true; setSync("busy","正在同步到 GitHub…");
  try{
    var done=false;
    for(var attempt=0;attempt<3&&!done;attempt++){
      await pull();
      var all=Object.assign({},remote);
      Object.keys(local).forEach(function(id){if(!all[id]||!newer(all[id],local[id]))all[id]=local[id]});
      if(remoteSha&&JSON.stringify(all)===JSON.stringify(remote)){done=true;break}
      var body={message:"notes sync "+new Date().toISOString(),content:btoa(await enc({v:1,notes:all})),branch:BRANCH};
      if(remoteSha) body.sha=remoteSha;
      var r=await api("PUT",body);
      if(r.ok){var j=await r.json();remoteSha=j.content&&j.content.sha;remote=all;done=true;break}
      if(r.status===409||r.status===422) continue;
      var e=new Error("http");e.status=r.status;throw e;
    }
    if(done){setSync("ok","已同步到 GitHub "+hm());emit()} else setSync("err","同步冲突，稍后自动重试");
    if(!done) schedulePush(15000);
  }catch(e){setSync("err",errText(e))}
  finally{pushing=false;if(pushAgain){pushAgain=false;push()}}
}
async function initialPull(){
  if(!token()) return;
  setSync("busy","正在读取 GitHub 上的笔记…");
  try{await pull();emit();
    var pending=Object.keys(local).some(function(id){return !remote[id]||newer(local[id],remote[id])});
    if(pending) push(); else setSync("ok","已和 GitHub 同步 "+hm());
  }catch(e){setSync("err",errText(e))}
}
function setupToken(){
  var cur=token();
  var v=window.prompt("粘贴 GitHub fine-grained token（只授权 innovation-radar 仓库，权限 Contents: Read and write）。\n留空并确定 = 关闭同步。",cur?"（已设置，直接确定保持不变）":"");
  if(v===null) return;
  v=v.trim();
  if(v==="（已设置，直接确定保持不变）") return;
  if(!v){lsDel(TK);setSync("","");decorate(true);return}
  lsSet(TK,v); decorate(true); initialPull();
}
document.addEventListener("visibilitychange",function(){if(document.visibilityState==="hidden"&&pushTimer)push()});

/* 笔记 tab 的说明文字和同步按钮 */
function decorate(force){
  var v=document.getElementById("notesView"); if(!v) return;
  var p=v.querySelector(".npriv"); if(!p) return;
  if(p.dataset.gh&&!force) return;
  p.dataset.gh="1"; p.textContent="";
  p.append(token()?"笔记先存在本浏览器，已开启同步：改动加密后存到 GitHub 仓库，每个工作日并入协作版。":"笔记存在本浏览器。还没开启同步，这里写的不会进协作版，换电脑或清缓存会丢。");
  var b=document.createElement("button");b.type="button";b.className="btn small";b.style.marginLeft="8px";b.textContent=token()?"同步设置":"开启同步";b.onclick=setupToken;p.append(b);
  if(token()){var s=document.createElement("span");s.id="ghsync";s.style.marginLeft="8px";s.className="nsave "+syncState[0];s.textContent=syncState[1];p.append(s)}
}

/* 给页面用的 db / user */
var notesCol={
  doc:function(id){
    if(id==null) id=rid();
    return {id:id,
      set:async function(body){
        var d=Object.assign({},body); if(!d.updated_at) d.updated_at=new Date().toISOString();
        local[id]=d; if(!saveLocal()){var e=new Error("quota");e.code="quota_exceeded";throw e}
        emit(); schedulePush();
      },
      delete:async function(){local[id]={deleted:true,updated_at:new Date().toISOString()};saveLocal();emit();schedulePush(1500)}
    };
  },
  onSnapshot:function(cb){listeners.push(cb);setTimeout(emit,0);return function(){listeners=listeners.filter(function(f){return f!==cb})}}
};
function denied(){var e=new Error("read only");e.code="permission_denied";throw e}
var db={
  collection:function(){return {onSnapshot:function(){return function(){}},doc:function(){return {set:async function(){denied()},delete:async function(){denied()}}}}},
  doc:function(){return {collection:function(){return notesCol}}}
};
var user={id:async function(){return "gh"},can:async function(){return false}};
var booted=false;
function boot(){
  if(booted) return; booted=true;
  prune();
  setTimeout(function(){
    var n=document.getElementById("notice");
    if(n){n.hidden=false;n.className="notice";n.textContent="只读快照，数据截至 "+(snap().as_of||"")+"，每个工作日自动更新。「我的笔记」可以直接写。"}
    var v=document.getElementById("notesView");
    if(v&&window.MutationObserver) new MutationObserver(function(){decorate(false)}).observe(v,{childList:true});
    initialPull();
  },0);
}
window.claude={use:async function(name){if(name==="db"){boot();return db}if(name==="user")return user;return null}};
})();
