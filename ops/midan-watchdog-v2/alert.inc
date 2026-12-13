async function notifyAccess(env,send=fetch){
 const id=env.MIDAN_PRIVATE_ALERT_ID;
 if(!/^[1-9][0-9]{4,15}$/.test(id||'')||!env.TELEGRAM_BOT_TOKEN||!env.SENDER_DB)return;
 const sql=alertPostgres(env.SENDER_DB.connectionString,{max:1,fetch_types:false,prepare:false,connect_timeout:4,idle_timeout:3});
 try{
  const [r]=await sql.unsafe('select midan_facebook.reserve_alert_v2() as send');
  if(r?.send!==true)return;
  const bot=async(method,params)=>{const res=await send('https://api.telegram.org/bot'+env.TELEGRAM_BOT_TOKEN+'/'+method,{method:'POST',redirect:'error',signal:AbortSignal.timeout(6000),headers:{'Content-Type':'application/json'},body:JSON.stringify(params)});if(!res.ok)return null;const data=await res.json();return data.ok?data.result:null};
  const chat=await bot('getChat',{chat_id:id});
  if(chat?.type!=='private'||String(chat.id)!==id)return;
  const m=await bot('sendMessage',{chat_id:id,protect_content:true,text:'ميدان الخبر | يتكرر رفض صلاحيات Publer منذ أكثر من عشرين دقيقة. يرجى مراجعة صلاحيات الحساب والربط. حُفظت الأخبار المنتظرة.'});
  if(m?.chat?.type==='private'&&String(m.chat.id)===id&&m.message_id)await sql.unsafe('select midan_facebook.mark_alert_v2()');
 }finally{await sql.end({timeout:1}).catch(()=>{})}
}