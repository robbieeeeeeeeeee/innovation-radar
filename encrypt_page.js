// 用法: node encrypt_page.js <输入html> <输出html> <密码>
// 把整页 HTML 用 AES-GCM 加密，密钥由密码经 PBKDF2-SHA256 (600000 次) 派生。
const fs = require('fs');
const crypto = require('crypto');
const [, , inFile, outFile, password] = process.argv;
if (!inFile || !outFile || !password) { console.error('usage: node encrypt_page.js in.html out.html password'); process.exit(1); }
const ITER = 600000;
const plain = fs.readFileSync(inFile);
const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12);
const key = crypto.pbkdf2Sync(password, salt, ITER, 32, 'sha256');
const c = crypto.createCipheriv('aes-256-gcm', key, iv);
const ct = Buffer.concat([c.update(plain), c.final(), c.getAuthTag()]);
const payload = JSON.stringify({ s: salt.toString('base64'), i: iv.toString('base64'), n: ITER, d: ct.toString('base64') });
const page = `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>创新产品雷达</title>
<style>
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f4f4f2;font:15px -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;color:#1a1a1a}
form{background:#fff;padding:32px 36px;border:1px solid #ddd;border-radius:8px;width:300px}
h1{font-size:18px;margin:0 0 18px}
input[type=password]{width:100%;box-sizing:border-box;padding:10px;font-size:15px;border:1px solid #bbb;border-radius:4px}
label{display:block;margin:12px 0;font-size:13px;color:#555}
button{width:100%;padding:10px;font-size:15px;background:#1a1a1a;color:#fff;border:0;border-radius:4px;cursor:pointer}
#msg{color:#b00020;font-size:13px;min-height:18px;margin-top:10px}
</style></head><body>
<form id="f"><h1>创新产品雷达</h1>
<input type="password" id="p" placeholder="请输入密码" autofocus autocomplete="current-password">
<label><input type="checkbox" id="r"> 在本设备记住密码</label>
<button type="submit">进入</button><div id="msg"></div></form>
<script type="application/json" id="enc">${payload}</script>
<script>
const E=JSON.parse(document.getElementById('enc').textContent);
const b64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
async function open_(pw){
  const base=await crypto.subtle.importKey('raw',new TextEncoder().encode(pw),'PBKDF2',false,['deriveKey']);
  const key=await crypto.subtle.deriveKey({name:'PBKDF2',salt:b64(E.s),iterations:E.n,hash:'SHA-256'},base,{name:'AES-GCM',length:256},false,['decrypt']);
  const buf=await crypto.subtle.decrypt({name:'AES-GCM',iv:b64(E.i)},key,b64(E.d));
  const html=new TextDecoder().decode(buf);
  try{sessionStorage.setItem('radar_pw_s',pw)}catch(_){}
  document.open();document.write(html);document.close();
}
const msg=document.getElementById('msg');
document.getElementById('f').addEventListener('submit',async e=>{
  e.preventDefault();msg.textContent='解密中…';
  const pw=document.getElementById('p').value, keep=document.getElementById('r').checked;
  try{await open_(pw);if(keep){try{localStorage.setItem('radar_pw',pw)}catch(_){}}}
  catch(err){msg.textContent='密码不对，请重试';}
});
(async()=>{let pw=null;try{pw=localStorage.getItem('radar_pw')}catch(_){}
  if(pw){try{await open_(pw)}catch(_){try{localStorage.removeItem('radar_pw')}catch(__){}}}})();
</script></body></html>`;
fs.writeFileSync(outFile, page);
console.log('ok', outFile, Math.round(page.length / 1024) + 'KB');
