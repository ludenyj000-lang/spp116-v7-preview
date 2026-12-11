
'use strict';
// Public preview: no admin, no submissions, no personal-data intake.
const http = require('node:http');
const {handle, db} = require('./server');
const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all();
// Product detail GET increments a view count in the original prototype.
// Neutralize every write inside this preview connection, including those GET effects.
for (const {name} of tables) {
  if (!/^[a-z_]+$/.test(name)) throw new Error('Unexpected table');
  for (const op of ['INSERT','UPDATE','DELETE']) db.exec(`CREATE TEMP TRIGGER preview_${name}_${op} BEFORE ${op} ON ${name} BEGIN SELECT RAISE(IGNORE); END`);
}
function preview(req,res) {
  res.setHeader('X-SPP-Release','v7-city-magazine');
  res.setHeader('X-Robots-Tag','noindex, nofollow');
  res.setHeader('Cache-Control','no-store');
  const url=new URL(req.url,'http://localhost');
  let path;
  try {path=decodeURIComponent(url.pathname);} catch {res.writeHead(400);return res.end('Bad request');}
  if (!['GET','HEAD'].includes(req.method)) {
    res.writeHead(403,{'Content-Type':'text/plain; charset=utf-8'});
    return res.end('規劃展示版不受理送件，請勿填入真實資料。');
  }
  if (path.startsWith('/admin') || path==='/status') {
    res.writeHead(403,{'Content-Type':'text/plain; charset=utf-8'});
    return res.end('公開展示版不提供後台與案件查詢。');
  }
  // Forms remain visible for design review, but controls and submission are disabled.
  const end=res.end.bind(res);
  res.end=(body,...args)=>{
    if(typeof body==='string' && /<!doctype html>/i.test(body)) {
      body=body.replace('<html lang="zh-Hant-TW">','<html lang="zh-Hant-TW" data-release="v7-city-magazine">').replace(/(<div class="demo" role="note">)[\s\S]*?(<\/div>)/, '$1v7 規劃展示版｜資料為虛構；不受理送件，請勿填入真實個資。$2');
      body=body.replace(/(<form\b[^>]*method=["']post["'][^>]*>)([\s\S]*?)(<\/form>)/gi, (_,open,inside,close)=>open+'<fieldset disabled><legend>展示表單，不受理送件</legend>'+inside+'</fieldset>'+close);
    }
    return end(body,...args);
  };
  if(req.method==='HEAD') req.method='GET';
  return handle(req,res);
}
if(require.main===module) {
  const server=http.createServer(preview);
  server.listen(Number(process.env.PORT||8118),process.env.HOST||'127.0.0.1',()=>console.log('SPP116 readonly preview ready'));
  process.on('SIGTERM',()=>server.close(()=>{db.close();process.exit(0)}));
}
module.exports={preview,db};
