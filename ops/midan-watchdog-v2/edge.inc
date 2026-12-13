async function observeEdge(env){
 const sql=db(env);
 try{const [r]=await sql`select midan_facebook.edge_observe_v2() as mode`;
 if(!r||r.mode==='error')console.log('watchdog edge needs inspection');
 if((r?.mode==='tick_stale'||r?.mode==='release_wake')&&env.FB_RECOVERY){
  let outcome='unavailable';
  try{
   const slot=Math.floor(Date.now()/60000);
   const res=await env.FB_RECOVERY.fetch('https://midan-facebook.internal/internal/tick',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({slot}),signal:AbortSignal.timeout(26000)});
   if(res.ok){const v=await res.json();outcome=v.state==='duplicate_tick'?'already_running':v.state==='ok'?'completed':'deferred'}
   else await res.body?.cancel();
  }catch{}
  await sql.unsafe("select midan_facebook.observe_recovery_v2($1)",[outcome]);
 }
 }catch{console.log('watchdog edge unavailable')}finally{await sql.end({timeout:1}).catch(()=>{})}
}
