// Production Midan Publisher deployments must be staged as Worker Versions.
// This command only promotes a version, never performs an upload.
import { pathToFileURL } from 'node:url';

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const required = {
  DB: 'd1', SENDER_DB: 'hyperdrive', TELEGRAM_BOT_TOKEN: 'secret_text',
  TELEGRAM_CHAT_ID: 'plain_text', TELEGRAM_WEBHOOK_SECRET: 'secret_text',
  LIVE_SEND: 'plain_text', LEGACY_NEWS_DISABLED: 'plain_text',
};
const fields = ['type','id','database_id','namespace_id','service','environment',
  'class_name','bucket_name','dataset','queue_name','text'];

function bindings(version) {
  const entries = version?.resources?.bindings;
  if (!Array.isArray(entries)) throw Error('Version does not expose binding metadata');
  const result = new Map();
  for (const b of entries) {
    if (!b || typeof b.name !== 'string' || typeof b.type !== 'string' || result.has(b.name))
      throw Error('Invalid or repeated binding metadata');
    result.set(b.name,b);
  }
  return result;
}

export function verify(active, candidate) {
  const a = bindings(active), b = bindings(candidate);
  const issues = [];
  for (const [name,type] of Object.entries(required)) {
    if (a.get(name)?.type !== type) issues.push('Active binding missing or invalid: ' + name);
    if (b.get(name)?.type !== type) issues.push('Candidate binding missing or invalid: ' + name);
  }
  for (const [name,previous] of a) {
    const staged = b.get(name);
    if (!staged) issues.push('Candidate dropped: ' + name);
    else if (fields.some(f => previous[f] !== staged[f]))
      issues.push('Candidate changed an existing binding: ' + name);
  }
  if (issues.length) throw Error(issues.join('; '));
  return { preserved: a.size, added: b.size - a.size };
}

export async function promote(api, candidate, expected, apply=false) {
  if (!uuid.test(candidate) || !uuid.test(expected) || candidate === expected)
    throw Error('Provide distinct candidate and expected-active version IDs');
  const readActive = async () => {
    const record = (await api('GET','/deployments')).deployments?.[0];
    const versions = record?.versions;
    if (!record?.id || versions?.length !== 1 || versions[0].percentage !== 100)
      throw Error('No single production version; refusing to change deployment');
    return {id: record.id, version: versions[0].version_id};
  };
  const active = await readActive();
  if (active.version !== expected) throw Error('Production differs from the expected version');
  const [before, after] = await Promise.all([expected,candidate].map(v=>api('GET','/versions/'+v)));
  if (before?.id !== expected || after?.id !== candidate) throw Error('Version identity mismatch');
  const report = verify(before,after);
  if (!apply) return { ...report, mode:'checked_only' };
  const recheck = await readActive();
  if (recheck.id !== active.id || recheck.version !== active.version)
    throw Error('Production changed during validation; not deployed');
  const deployed = await api('POST','/deployments',{
    strategy:'percentage', versions:[{version_id:candidate,percentage:100}],
    annotations:{'workers/message':'Promote Midan publisher after production binding verification'},
  });
  const live = await readActive();
  if (!deployed?.id || live.id !== deployed.id || live.version !== candidate)
    throw Error('Deployment not confirmed; check production without retrying blindly');
  return {...report,mode:'deployed',deployment:live.id};
}

async function main() {
  const [candidate, expected, mode, ...rest] = process.argv.slice(2);
  if (rest.length || (mode && mode !== '--apply'))
    throw Error('Usage: node safe-publisher-deploy.mjs CANDIDATE EXPECTED_ACTIVE [--apply]');
  const account=process.env.CLOUDFLARE_ACCOUNT_ID, token=process.env.CLOUDFLARE_API_TOKEN;
  if (!/^[0-9a-f]{32}$/i.test(account??'') || !token)
    throw Error('Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN');
  const root = 'https://api.cloudflare.com/client/v4/accounts/'+account+'/workers/scripts/midan-publisher';
  const api = async (method,path,body) => {
    const response = await fetch(root+path,{method,signal:AbortSignal.timeout(20000),
      headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
      body:body===undefined?undefined:JSON.stringify(body)});
    const payload=await response.json();
    if (!response.ok || !payload.success)
      throw Error('Cloudflare rejected '+method+' '+path+' (HTTP '+response.status+')');
    return payload.result;
  };
  console.log(JSON.stringify(await promote(api,candidate,expected,mode==='--apply')));
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href)
  main().catch(e=>{ console.error(e.message); process.exitCode=1; });
