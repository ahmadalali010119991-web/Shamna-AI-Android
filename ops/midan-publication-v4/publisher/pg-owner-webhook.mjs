import {lightestTelegramVideo} from './telegram-lightest-video.mjs';
import {ownerHeadline} from './editorial-headline.mjs';
import {classify} from './owner-direct.mjs';
import {postgres} from './pg.mjs';
const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),x=>x.toString(16).padStart(2,'0')).join('');
export async function captureNativeOwnerWebhook(env,u){
 const m=u.channel_post??u.edited_channel_post;
 if(!m||String(m.chat?.id)!=='-1004495241987'||m.chat.type!=='channel')return null;
 const x=classify(m),edited=Boolean(u.edited_channel_post),sourceKey='private-source99:'+x.id;
 const p={chat_id:String(m.chat.id),message_id:x.id,kind:x.kind,text:x.text,media:x.media,group:x.group};
 let draft=null;
 if(x.kind==='text'&&!edited&&x.id>19&&Date.now()-Date.parse(x.at)<=21600000){
  const first=x.text.split(/\r?\n/).find(v=>v.trim())?.trim()||'خبر';
  const title=ownerHeadline(x.text);
  if(title)draft=JSON.stringify({id:'private-source99-'+x.id,sourceKey,sourceUrl:'https://t.me/Private_Source99/'+x.id,sourceId:'private-source99',source:'خاص بميدان الخبر',title,fullText:x.text,publishedAt:x.at,priority:'high',category:'local',verification:'source_report',editorialApproved:true,isOfficialDecision:false,mediaRightsVerified:true,sourceMediaKind:'text',ownerText:true,ownerBodySha256:await hash(x.text),images:[],hasOriginalVideo:false});
 }
 const sql=postgres(env.SENDER_DB.connectionString,{max:1,fetch_types:false,prepare:false,connect_timeout:5,idle_timeout:5});
 try{const [r]=await sql`select midan_dispatch.capture_owner_webhook_v1(${u.update_id}::bigint,${x.id}::bigint,${x.at}::timestamptz,${edited}::boolean,${x.kind},${sql.json(p)}::jsonb,${draft}::text) as state`;return {state:r?.state,sourceKey,kind:x.kind,video:x.kind==='video'&&!edited&&x.group===null&&x.id>=46&&x.text?{id:x.id,at:x.at,body:x.text,updateId:u.update_id,quality:lightestTelegramVideo(m.video)}:null};}finally{await sql.end({timeout:1});}
}

