// 用法: node gh_notes.js <gh_notes.enc.json> <密码>
// 解密 GitHub 页面写入 notes-sync 分支的笔记改动，输出 JSON：{"notes":{"<id>":{title,html,text,created_at,updated_at,hidden_public} 或 {deleted:true,updated_at}}}
const fs = require('fs');
const crypto = require('crypto');
const [, , file, password] = process.argv;
if (!file || !password) { console.error('usage: node gh_notes.js file password'); process.exit(1); }
const E = JSON.parse(fs.readFileSync(file, 'utf8'));
const key = crypto.pbkdf2Sync(password, Buffer.from(E.s, 'base64'), E.n, 32, 'sha256');
const d = Buffer.from(E.d, 'base64');
const dc = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(E.i, 'base64'));
dc.setAuthTag(d.subarray(d.length - 16));
const out = JSON.parse(Buffer.concat([dc.update(d.subarray(0, d.length - 16)), dc.final()]).toString('utf8'));
process.stdout.write(JSON.stringify({ notes: out.notes || {} }, null, 1) + '\n');
