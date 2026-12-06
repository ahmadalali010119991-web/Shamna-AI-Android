const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const h=fs.readFileSync('app/src/main/assets/index.html','utf8');
const scripts=[...h.matchAll(/<script>([\s\S]*?)<\/script>/g)];assert(scripts.length);for(const s of scripts)new vm.Script(s[1]);
const fn=h.match(/function photoGeometry\([\s\S]*?\n}/)[0];
const geo=vm.runInNewContext(fn+';photoGeometry');
let count=0;for(const [w,h] of [[1200,1800],[1920,1080],[2400,2400],[155,198]])for(const [fw,fh] of [[1600,640],[1200,600],[1200,800],[1600,360],[1080,1100]])for(const z of [.5,1,1.5,3])for(const mode of ['contain','cover'])for(const x of [0,.5,1]){const r=geo(w,h,fw,fh,mode,z,x,.5);assert(Math.abs(r.dw/r.dh-w/h)<1e-10);assert(r.dw>0&&r.dh>0);if(mode==='contain'&&z<=1){assert(r.dx>=-1e-8&&r.dy>=-1e-8&&r.dx+r.dw<=fw+1e-8&&r.dy+r.dh<=fh+1e-8)}count++;}
assert(!h.includes("text('صورة أرشيفية'"));assert(!h.includes('libraryArchive'));assert(h.includes('id="zoom"'));assert(h.includes('id="personGallery"'));console.log(count+' geometry combinations passed; script syntax and label removal checked');
