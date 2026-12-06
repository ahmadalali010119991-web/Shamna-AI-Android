const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const h=fs.readFileSync('app/src/main/assets/index.html','utf8'),j=fs.readFileSync('app/src/main/java/com/midanalkhabar/studio/MainActivity.java','utf8');
for(const s of h.matchAll(/<script>([\s\S]*?)<\/script>/g))new vm.Script(s[1]);
for(const name of ['generativelanguage.googleapis.com','gemini','midanAIResult','apiKey','freeConsent','aiSettings','requestAI','id="ai"','aiWorker','public void rewrite('])assert(!(h+j).toLowerCase().includes(name.toLowerCase()),name);
assert(h.includes('id="polish"')&&h.includes('id="copy"'));assert(j.includes('public String catalogAsset('));console.log('Cloud text editor removed from UI, JavaScript and native bridge; local proofreading and library preserved');