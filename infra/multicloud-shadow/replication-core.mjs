// Synthetic-only replication. No publishing or secret handling. Dependency-injected durable adapters.
export async function replicateOne({journal, destinations, digest, destination, eventId, leaseToken}) {
  if(!["prisma","turso"].includes(destination)||typeof eventId!=="string"||!eventId||eventId.length>128||typeof leaseToken!=="string"||!leaseToken||typeof digest!=="function")return {status:"invalid_input"};
  const dest=destinations?.[destination];
  if(!dest||typeof dest.putIfAbsent!=="function"||typeof dest.read!=="function")return {status:"not_configured"};
  let row;
  try {row=await journal.claim(destination,eventId,leaseToken)} catch{return {status:"claim_failed"}}
  if(!row)return {status:"not_claimed"};
  const same=row.event_id===eventId&&row.destination===destination&&row.lease_token===leaseToken;
  if(!same||typeof row.payload_text!=="string"||!/^[a-f0-9]{64}$/.test(row.content_hash??""))return {status:"invalid_claim"};
  try {
    const doc=JSON.parse(row.payload_text);
    if(doc?.synthetic!==true||doc?.neverPublish!==true)return {status:"unsafe_payload"};
    if(await digest(row.payload_text)!==row.content_hash)return {status:"source_integrity_failure"};
  } catch{return {status:"source_integrity_failure"}}
  try {
    await dest.putIfAbsent(eventId,row.payload_text);
    const read=await dest.read(eventId);
    if(typeof read!=="string")return {status:"readback_unavailable"};
    if(read!==row.payload_text||await digest(read)!==row.content_hash) {
      return {status:await journal.conflict(destination,eventId,leaseToken,row.content_hash)===true?"conflict":"lease_lost"};
    }
    return {status:await journal.ack(destination,eventId,leaseToken,row.content_hash)===true?"acked":"lease_lost"};
  } catch {return {status:"retry_after_lease"}}
}
