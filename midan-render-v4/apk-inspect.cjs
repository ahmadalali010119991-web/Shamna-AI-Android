'use strict';
const {execFile}=require('node:child_process'),{promisify}=require('node:util');
const exec=promisify(execFile);
const PACKAGES=new Set(['com.midanalkhabar.app','com.syrianlira.calculator','com.shamna.ai','com.dallalna.android']);
function parseBadging(text){
 const m=/^package: name='([^']+)' versionCode='([0-9]+)' versionName='([^']+)'/m.exec(text);
 if(!m||!PACKAGES.has(m[1])||!Number.isSafeInteger(Number(m[2]))||Number(m[2])<1||Number(m[2])>2100000000||!/^[A-Za-z0-9._+-]{1,64}$/.test(m[3]))throw Error('APK_METADATA_INVALID');
 return {packageName:m[1],versionCode:Number(m[2]),versionName:m[3]};
}
function parseSigner(text){
 if(!/^Verifies\s*$/m.test(text)||!/^Number of signers:\s*1\s*$/m.test(text))throw Error('APK_SIGNATURE_INVALID');
 const lines=text.split(/\r?\n/).filter(l=>/certificate SHA-256 digest:/i.test(l)&&!/^\s*Source Stamp/i.test(l));
 const ids=lines.map(l=>/^\s*(?:(?:V[1234](?:\.1)? )?Signer #1)\s+certificate SHA-256 digest:\s*([a-f0-9]{64})\s*$/i.exec(l)?.[1]?.toLowerCase());
 if(!ids.length||ids.some(x=>!x)||new Set(ids).size!==1)throw Error('APK_SIGNATURE_INVALID');
 return ids[0];
}
function validIdentity(r){return r?.signatureVerified===true&&PACKAGES.has(r.packageName)&&Number.isSafeInteger(r.versionCode)&&r.versionCode>0&&r.versionCode<=2100000000&&typeof r.versionName==='string'&&/^[A-Za-z0-9._+-]{1,64}$/.test(r.versionName)&&/^[a-f0-9]{64}$/.test(r.certificateSha256||'');}
async function inspect(file){
 try{
 const opts={timeout:45000,maxBuffer:512*1024,env:{PATH:process.env.PATH,HOME:process.env.HOME,TMPDIR:process.env.TMPDIR,JAVA_TOOL_OPTIONS:'-Xmx128m'}};
 const a=await exec('aapt',['dump','badging',file],opts);
 const s=await exec('apksigner',['verify','--verbose','--print-certs',file],opts);
 const result={...parseBadging(a.stdout),certificateSha256:parseSigner(s.stdout),signatureVerified:true};
 if(!validIdentity(result))throw Error('APK_METADATA_INVALID');return result;
 }catch(e){if(['APK_METADATA_INVALID','APK_SIGNATURE_INVALID'].includes(e?.message))throw e;throw Error('APK_VERIFIER_FAILED');}
}
module.exports={parseBadging,parseSigner,validIdentity,inspect};
