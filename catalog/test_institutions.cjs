const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');const h=fs.readFileSync('app/src/main/assets/index.html','utf8');for(const s of h.matchAll(/<script>([\s\S]*?)<\/script>/g))new vm.Script(s[1]);const fns=['norm','personKey','availableLegacy','galleryPhotos','entries'].map(n=>{const i=h.indexOf('function '+n+'(');return h.slice(i,h.indexOf('\n',i))});const curated=[{id:'p001',name:'اسم',country:'سورية',category:'person',legacy:[{id:'p001-old'},{id:'p001-excluded',editorialSoloVerified:true,soloExcluded:true}],variants:[{id:'p001-v1',soloScreen:'single-frontal-no-separate-profile'},{id:'p001-v2',soloExcluded:true,soloScreen:'single-frontal-no-separate-profile'},{id:'p001-v3'},{id:'p001-v4',quarantined:true,editorialSoloVerified:true}]},{id:'b001',name:'مقر',country:'سورية',category:'place',variants:[{id:'b001-v1'}]},{id:'i001',name:'مقر',country:'سورية',category:'institution',variants:[]}];const local=[{id:'local1',name:'مقر',country:'سورية',category:'place',localAsset:'abc'},{id:'local2',name:'مقر',country:'سورية',category:'place',localAsset:'def'}];const out=vm.runInNewContext(fns.join('\n')+';entries().map(e=>[e.id,galleryPhotos(e).length])',{curated,userLibrary:local});assert.equal(JSON.stringify(out),JSON.stringify([['p001',1],['b001',3],['i001',0]]));const legacy=vm.runInNewContext(fns.join('\n')+';availableLegacy(curated[0]).length',{curated,userLibrary:local});assert.equal(legacy,0);console.log('Strict solo and quarantine filters; Institution grouping, multiple manual images, distinct category identities passed');
async function verifyPortraitAssetFallback(){
 const start=h.indexOf('async function portraitData(');
 const end=h.indexOf('async function fillPortrait(',start);
 assert.ok(start>=0&&end>start);
 let calls=0;
 const native={catalogAsset:()=>''};
 const context={window:{MidanNative:native},MidanNative:native,isLocal:e=>Boolean(e.localAsset),localPhoto:()=> 'local-photo',remotePortrait:async()=>{calls++;return {data:'remote-photo'};}};
 const get=vm.runInNewContext(h.slice(start,end)+';portraitData',context);
 await assert.rejects(get({id:'p001-v1',asset:true,category:'person'},true),/catalog asset missing/);
 await assert.rejects(get({id:'p001',category:'person'},false),/local catalog photo unavailable/);
 assert.equal(calls,0);
 native.catalogAsset=()=> 'verified-photo';
 assert.equal((await get({id:'p001-v1',asset:true,category:'person'},true)).data,'verified-photo');
 assert.equal((await get({id:'local1',localAsset:'manual',category:'person'},true)).data,'local-photo');
 await assert.rejects(get({id:'b001',category:'place'},true),/local catalog photo unavailable/);
 assert.equal(calls,0);
 context.window={};
 assert.equal((await get({id:'p001-v1',asset:true,category:'person'},true)).data,'portraits/p001-v1-thumb.jpg');
 console.log('Missing reviewed portrait cannot fall back to unreviewed remote image; local institution assets preserved; remote fallback forbidden');
}
verifyPortraitAssetFallback().catch(e=>{console.error(e);process.exitCode=1;});


const mediumFunction=h.slice(h.indexOf('function mediumReviewPhotos('),h.indexOf('\n',h.indexOf('function mediumReviewPhotos(')));
const medium=vm.runInNewContext(mediumFunction+';mediumReviewPhotos',{});
const preview={id:'p001',mediumPreview:true,sourceMetadataPassed:true,editorialCompositionVerified:true};
assert.equal(medium({category:'person',variants:[],mediumPreviews:[preview]}).length,1);
assert.equal(medium({category:'person',variants:[{id:'p001-v1'}],mediumPreviews:[preview]}).length,0);
assert.equal(medium({category:'person',variants:[],mediumPreviews:[{...preview,quarantined:true},{...preview,sourceMetadataPassed:false}]}).length,0);
assert.equal(medium({category:'institution',variants:[],mediumPreviews:[preview]}).length,0);
assert.ok(h.includes("async function chooseLibrary(e){if(e.mediumPreview)"));
console.log('Medium previews remain separate, read-only and excluded from strict gallery slots');
