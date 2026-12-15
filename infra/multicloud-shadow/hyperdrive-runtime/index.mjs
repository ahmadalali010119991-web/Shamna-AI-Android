// Deployment candidate: native Hyperdrive connections to the two isolated test databases.
// No secret values in source, no public API, no production data, no publishing.
import { Client } from "pg";
import { verifyCheckpoint } from "../backup-recovery-core.mjs";

const sourceSQL = `SELECT manifest_text,
 encode(sha256(convert_to(manifest_text,'UTF8')),'hex') AS manifest_hash,item_count
 FROM (SELECT jsonb_agg(to_jsonb(j) ORDER BY event_id,destination)::text AS manifest_text,count(*)::int AS item_count
 FROM (SELECT event_id,destination,message_id::text,source_version::text,payload_text,content_hash,state,attempts,acked_at::text
 FROM midan_shadow.replication_journal_v1 WHERE synthetic ORDER BY event_id,destination LIMIT 1001) j) m`;
const digest = async text => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(text))),b=>b.toString(16).padStart(2,"0")).join("");
function client(binding) {
 if (!binding || typeof binding.connectionString !== "string") throw Error("missing_binding");
 return new Client({connectionString:binding.connectionString,connectionTimeoutMillis:5000,query_timeout:10000});
}
export async function checkpoint(env) {
 let source, backup, inTxn=false;
 try {
  if(env.SHADOW_CHECKPOINT_ENABLED!=="true") return {status:"disabled"};
  source=client(env.AIVEN_SHADOW_DB);backup=client(env.PRISMA_SHADOW_DB);
  await backup.connect();await backup.query("BEGIN");inTxn=true;
  const lock=await backup.query("SELECT pg_try_advisory_xact_lock(204281,1) AS acquired");
  if(lock.rows[0]?.acquired!==true) return {status:"busy"};
  await source.connect();
  const response=await source.query(sourceSQL),row=response.rows[0];
  const count=Number(row?.item_count);
  if(!Number.isSafeInteger(count)||count<1||count>1000||typeof row?.manifest_text!=="string"||row.manifest_text.length>2000000) return {status:"source_invalid"};
  const next=await backup.query("SELECT (coalesce(max(checkpoint_seq),0)+1)::text AS seq FROM midan_shadow.journal_checkpoint_v1");
  const seq=Number(next.rows[0]?.seq),now=Date.now();
  const candidate={checkpoint_seq:seq,created_ms:now,item_count:count,manifest_text:row.manifest_text,manifest_hash:row.manifest_hash};
  const verified=await verifyCheckpoint(candidate,digest,now,300000);
  if(!verified.ok) return {status:"source_invalid"};
  // Commit only after validating the exact stored bytes and count.
  const stored=await backup.query("INSERT INTO midan_shadow.journal_checkpoint_v1(checkpoint_seq,source_name,manifest_text,manifest_hash,item_count) VALUES($1,'aiven-synthetic',$2,$3,$4) RETURNING checkpoint_seq",[seq,row.manifest_text,row.manifest_hash,count]);
  if(stored.rowCount!==1) return {status:"insert_unverified"};
  const read=await backup.query("SELECT manifest_text,manifest_hash,item_count FROM midan_shadow.journal_checkpoint_v1 WHERE checkpoint_seq=$1",[seq]);
  const b=read.rows[0];
  if(read.rowCount!==1||b?.manifest_text!==row.manifest_text||b?.manifest_hash!==row.manifest_hash||Number(b?.item_count)!==count) return {status:"readback_unverified"};
  await backup.query("COMMIT");inTxn=false;
  return {status:"checkpoint_verified",rows:count,sequence:seq};
 } catch {return {status:"connection_or_query_failed"}}
 finally {
  if(inTxn&&backup)try{await backup.query("ROLLBACK")}catch{}
  await Promise.allSettled([source?.end(),backup?.end()]);
 }
}
export default {
 async fetch(){return new Response(null,{status:404})},
 async scheduled(controller,env) {
   const result=await checkpoint(env);
   // No connection strings, SQL errors, payloads, or credentials in logs.
   console.log(JSON.stringify({component:"midan-shadow-checkpoint",status:result.status,rows:result.rows??0}));
   if(!["disabled","busy","checkpoint_verified"].includes(result.status)) throw Error("checkpoint_not_verified");
 }
};
