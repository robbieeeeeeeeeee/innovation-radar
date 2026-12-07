// 用法: node build.js <公开版html> <输出index.html> <密码>
// 把 gh_shim.js（GitHub 版笔记读写）内联进页面 <head>，再用 encrypt_page.js 加密成 index.html。
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');
const [, , inFile, outFile, password] = process.argv;
if (!inFile || !outFile || !password) { console.error('usage: node build.js in.html out.html password'); process.exit(1); }
const shim = fs.readFileSync(path.join(__dirname, 'gh_shim.js'), 'utf8').replace(/<\/script/gi, '<\\/script');
let html = fs.readFileSync(inFile, 'utf8');
if (!html.includes('</head>')) { console.error('no </head> in page'); process.exit(1); }
html = html.replace('</head>', '<script>\n' + shim + '\n</script>\n</head>');
const snap = html.match(/<script type="application\/json" id="snapshot">([\s\S]*?)<\/script>/);
let nNotes = 0;
try { nNotes = (JSON.parse(snap[1]).notes || []).length; } catch (_) {}
const tmp = path.join(os.tmpdir(), 'radar_gh_' + process.pid + '.html');
fs.writeFileSync(tmp, html);
execFileSync('node', [path.join(__dirname, 'encrypt_page.js'), tmp, outFile, password], { stdio: 'inherit' });
fs.unlinkSync(tmp);
console.log('notes in snapshot:', nNotes);
