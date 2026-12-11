// Install @electric-sql/pglite@0.3.15 in a scratch checkout, then run this module.
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const src=readFileSync(new URL('../worker.mjs',import.meta.url),'utf8');
const usage=src.match(/const \[usage\]=await q\(tx,"([^"]+)"\);/)[1];
const pick=src.match(/const \[r\]=await q\(tx,"(select o.message_id[^"]+)"/)[1];
const policy=new Function('usage','c','if(usage.daily>=c.page_daily_limit)return null; '+src.match(/const allowRoutine=[^;]+;/)[0]+' return allowRoutine;');
const db=new PGlite();
await db.exec(`create schema midan_facebook; create table midan_facebook.outbox (
message_id integer primary key, job jsonb not null, state text, diagnostic text, attempted_at timestamptz, provider text, next_check timestamptz default now(), studio_attempts int default 0
);`);
const s=await db.query('select now() as ts');const now=s.rows[0].ts; 
const at=(n)=>new Date(now.getTime()-n*60000);
async function put(id,p,k,ago,state='published',diag=null,next=at(1)){
 await db.query('insert into midan_facebook.outbox(message_id,job,state,diagnostic,attempted_at,next_check) values($1,$2,$3,$4,$5,$6)',[id,JSON.stringify({priority:p,kind:k}),state,diag,ago===null?null:at(ago),next]);
}
async function load(r,h,age=18){await db.exec('truncate midan_facebook.outbox');for(let i=1;i<=r;i++)await put(i,'normal','news',age+(i-1)*.5);for(let i=1;i<=h;i++)await put(100+i,'high','news',20+i); }
async function fetch(studio=true){
 const u=(await db.query(usage)).rows[0]; const open=policy(u,{page_daily_limit:100});
 if(open===null)return [u,null];const row=(await db.query(pick,[studio,open])).rows[0];return [u,row?.message_id??null]; }
let n=0; const want=(actual,exp)=>{assert.deepEqual(actual,exp);n++;};
await load(0,0);await put(201,'normal','news',null,'pending');want((await fetch())[1],201);
await load(1,0,16);await put(201,'normal','news',null,'pending');want((await fetch())[1],null);
await load(1,0,17.1);await put(201,'normal','news',null,'pending');want((await fetch())[1],201);
await load(1,0,16);await put(201,'normal','news',null,'pending');await put(202,'urgent','news',null,'pending');want((await fetch())[1],202);
await load(85,0);await put(201,'normal','news',null,'pending');want((await fetch())[1],null);
await put(202,'normal','awareness',null,'pending');want((await fetch())[1],202);
await put(203,'critical','news',null,'pending');want((await fetch())[1],203);
await load(85,14);await put(201,'high','news',null,'pending');want((await fetch())[1],201);
await load(85,15);await put(201,'critical','news',null,'pending');want((await fetch())[0].daily,100);want((await fetch())[1],null);
await load(84,15);await put(201,'normal','news',null,'pending');want((await fetch())[1],201);
await load(86,14);await put(201,'normal','news',null,'pending');want((await fetch())[1],null);await db.query('update midan_facebook.outbox set attempted_at=$1 where message_id in (1,2)',[at(1441)]);want((await fetch())[1],201);
await load(0,0);await put(201,'normal','news',null,'hold','studio_image_required');want((await fetch(false))[1],null);want((await fetch(true))[1],201);
await load(1,0,16);await put(201,'normal','rates',null,'pending',null,new Date(now.getTime()+60000));want((await fetch())[1],null);
await put(202,null,null,16);want((await fetch())[0].routine,2);
assert(src.includes('pg_advisory_xact_lock(1343527822)'));assert(src.includes('for update skip locked'));
const ordinary=[];const urgent=[];let peak=0;for(let minute=0;minute<2880;minute++){
 const after=(times)=>times.filter(x=>minute-x<1440);const r=after(ordinary);const u=after(urgent);
 if(r.length+u.length<100){
   if(minute%101===0)urgent.push(minute);
   else if(r.length<85 && (r.length===0||minute-r.at(-1)>=17))ordinary.push(minute);
 }
 peak=Math.max(peak,after(ordinary).length+after(urgent).length);
}
want(peak,100);assert(ordinary.every((x,i)=>i===0||x-ordinary[i-1]>=17));
console.log(JSON.stringify({assertions:n,peak,ordinary:ordinary.length,urgent:urgent.length}));
await db.close();
