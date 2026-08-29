const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT || 8080);
const CREATOR_ID = '1780243477';
const ADMIN_SALT = Buffer.from(process.env.ADMIN_SALT || 'f713f5ab94e3604679e735d25c2a9e08', 'hex');
const ADMIN_HASH = Buffer.from(process.env.ADMIN_HASH || 'fbf04ab2e81f890b75ff34c35973fa2ad97acde100f80994a3006655b4095aca819aed208d85cd623009cc59538a713cc6c6e00e74795407c4f639705ac271c4', 'hex');
const DATA = path.join(__dirname, 'data.json');
const sessions = new Map();
const sseClients = new Set();

function load(){ try{return JSON.parse(fs.readFileSync(DATA,'utf8'));}catch{return {users:[{id:CREATOR_ID,username:'',name:'',premium:false,verified:true,nft_username:'',nfts:[]}],rooms:[],messages:[],nft_transfers:[]};} }
let db=load();
if(!db.users.find(u=>String(u.id)===CREATOR_ID)) db.users.push({id:CREATOR_ID,username:'',name:'',premium:false,verified:true,nft_username:'',nfts:[]});
for(const u of db.users) if(!Array.isArray(u.nfts)) u.nfts=[];
function save(){fs.writeFileSync(DATA,JSON.stringify(db,null,2));}
function json(res,status,obj){const b=JSON.stringify(obj);res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Content-Length':Buffer.byteLength(b),'Access-Control-Allow-Origin':'*'});res.end(b);}
function body(req){return new Promise((resolve,reject)=>{let s='';req.on('data',c=>{s+=c;if(s.length>2e6) req.destroy();});req.on('end',()=>{try{resolve(s?JSON.parse(s):{});}catch(e){reject(e);}});});}
function isCreator(req){const h=req.headers.authorization||''; const token=h.startsWith('Bearer ')?h.slice(7):''; return token && sessions.has(token) && sessions.get(token)===CREATOR_ID;}
function scryptOk(password){const h=crypto.scryptSync(password,ADMIN_SALT,64,{N:16384,r:8,p:1});return crypto.timingSafeEqual(h,ADMIN_HASH);}
function emit(event,data){const payload=`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;for(const r of sseClients){try{r.write(payload);}catch{}}}
function findUserByUsername(username){const x=String(username||'').replace(/^@/,'').toLowerCase();return db.users.find(u=>String(u.username||'').toLowerCase()===x);}

const server=http.createServer(async(req,res)=>{
  try{
    if(req.method==='OPTIONS'){res.writeHead(204,{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'Content-Type, Authorization','Access-Control-Allow-Methods':'GET,POST,OPTIONS'});return res.end();}
    if(req.url==='/api/health'){return json(res,200,{ok:true,users:db.users.length,rooms:db.rooms.length,messages:db.messages.length,nft_transfers:db.nft_transfers.length});}
    if(req.method==='POST' && req.url==='/api/admin/login'){
      const b=await body(req); if(String(b.user_id)!==CREATOR_ID || !scryptOk(String(b.password||''))) return json(res,401,{error:'Unauthorized'});
      const token=crypto.randomBytes(32).toString('hex');sessions.set(token,CREATOR_ID);return json(res,200,{token});
    }
    if(req.method==='GET' && req.url==='/api/events'){
      res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache','Connection':'keep-alive','Access-Control-Allow-Origin':'*'});res.write('retry: 3000\n\n');sseClients.add(res);req.on('close',()=>sseClients.delete(res));return;
    }
    if(req.method==='POST' && req.url==='/api/admin/give'){
      if(!isCreator(req)) return json(res,403,{error:'Creator only'}); const b=await body(req); const u=db.users.find(x=>String(x.id)===String(b.user_id)); if(!u)return json(res,404,{error:'User not found'});
      if(b.kind==='premium')u.premium=true; else if(b.kind==='verified')u.verified=true; else if(b.kind==='phone')u.phone=String(b.value||''); else if(b.kind==='nft_username')u.nft_username=String(b.value||'').replace(/^@/,''); else if(b.kind==='nft'){u.nfts.push({...b.value,id:'nft_'+Date.now(),from:'Cryptogram creator'});} else return json(res,400,{error:'Unknown kind'}); save();emit('user_update',u);return json(res,200,{ok:true,user:u});
    }
    if(req.method==='POST' && req.url==='/api/nft/transfer'){
      const b=await body(req); const from=db.users.find(u=>String(u.id)===String(b.from_user_id)); const to=findUserByUsername(b.to_username); if(!from)return json(res,404,{error:'Sender not found'}); if(!to)return json(res,404,{error:'Получатель не найден'});
      const nft=b.nft||{}; const idx=from.nfts.findIndex(x=>String(x.id)===String(nft.id)); if(idx<0)return json(res,409,{error:'NFT отсутствует у отправителя'});
      const moved=from.nfts.splice(idx,1)[0]; to.nfts.push({...moved,from:from.name||from.username||'Cryptogram user',received_at:new Date().toISOString()});
      const transfer={id:'tr_'+Date.now(),from_user_id:from.id,to_user_id:to.id,nft:moved,message:String(b.message||'').slice(0,120),created_at:new Date().toISOString()};db.nft_transfers.push(transfer);save();emit('nft_transfer',transfer);return json(res,200,{ok:true,transfer});
    }
    if(req.method==='POST' && req.url==='/api/users/register'){
      const b=await body(req);const id=String(b.id||'');const username=String(b.username||'').replace(/^@/,'');const name=String(b.name||'').trim();if(!/^\d{5,15}$/.test(id)||!/^[A-Za-z0-9_]{4,32}$/.test(username)||!name)return json(res,400,{error:'Invalid registration'});if(findUserByUsername(username)&&String(findUserByUsername(username).id)!==id)return json(res,409,{error:'Username занят'});let u=db.users.find(x=>String(x.id)===id);if(!u){u={id,username,name,premium:false,verified:false,nft_username:'',nfts:[]};db.users.push(u);}else{u.username=username;u.name=name;}save();return json(res,200,{ok:true,user:u});
    }
    if(req.method==='GET' && req.url.startsWith('/api/search')){const q=new URL(req.url,'http://localhost').searchParams.get('q')||'';const clean=q.replace(/^@/,'').toLowerCase();const users=db.users.filter(u=>String(u.username||'').toLowerCase().includes(clean)||String(u.name||'').toLowerCase().includes(clean)).slice(0,30);return json(res,200,{users,rooms:db.rooms.filter(r=>String(r.username||'').toLowerCase().includes(clean)).slice(0,30)});}
    if(req.method==='POST' && req.url==='/api/rooms') {const b=await body(req);const r={id:'room_'+Date.now(),type:b.type==='channel'?'channel':'group',name:String(b.name||'Новая группа').slice(0,64),username:String(b.username||'').replace(/^@/,''),members:[String(b.user_id||'')]};db.rooms.push(r);save();emit('room_update',r);return json(res,200,{ok:true,room:r});}
    if(req.method==='POST' && /^\/api\/rooms\/[^/]+\/messages$/.test(req.url)){const roomId=req.url.split('/')[3];const b=await body(req);const m={id:'msg_'+Date.now(),room_id:roomId,user_id:String(b.user_id||''),text:String(b.text||'').slice(0,4000),created_at:new Date().toISOString()};db.messages.push(m);save();emit('message',m);return json(res,200,{ok:true,message:m});}
    if(req.method==='GET' && /^\/api\/rooms\/[^/]+\/messages$/.test(req.url)){const roomId=req.url.split('/')[3];return json(res,200,{messages:db.messages.filter(m=>m.room_id===roomId).slice(-200)});}
    if(req.method==='GET' && (req.url==='/'||req.url==='/index.html')){const f=path.join(__dirname,'Cryptogram_ACCOUNT_SYSTEM.html');const b=fs.readFileSync(f);res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});return res.end(b);}
    res.writeHead(404);res.end('Not found');
  }catch(e){console.error(e);json(res,500,{error:'Server error'});}
});
server.listen(PORT,()=>console.log(`Cryptogram server listening on :${PORT}`));
