// Recover only public video links from the exact authorized channel post.
export async function parseExact(response,item){
 if(!response.ok||!(response.headers.get('content-type')||'').includes('text/html')){await response.body?.cancel();return []}
 const reader=response.body?.getReader();if(!reader)return [];
 const decoder=new TextDecoder();let size=0,html='';
 try{for(;;){const x=await reader.read();if(x.done)break;size+=x.value.length;if(size>1500000){await reader.cancel();return []}html+=decoder.decode(x.value,{stream:true})}html+=decoder.decode()}finally{reader.releaseLock()}
 const root='.tgme_widget_message[data-post]';let active=false,matched=0,at=null,refs=[];
 const add=raw=>{try{const u=new URL(String(raw||'').replace(/&amp;/g,'&'));if(u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&u.href.length<=2048&&!/\.(?:jpe?g|gif|webp|avif|png|svg)$/i.test(u.pathname)&&/(^|\.)(telegram-cdn\.org|telesco\.pe|telegram\.org|cdn-telegram\.org)$/i.test(u.hostname)&&!refs.includes(u.href)&&refs.length<30)refs.push(u.href)}catch{}};
 const rw=new HTMLRewriter().on(root,{element(e){if(e.getAttribute('data-post')?.toLowerCase()!==(item.channel+'/'+item.mid).toLowerCase())return;matched++;active=true;e.onEndTag(()=>{active=false})}})
 .on(root+' time[datetime]',{element(e){if(active)at=e.getAttribute('datetime')}})
 .on(root+' video,'+root+' video source,'+root+' .tgme_widget_message_video,'+root+' .tgme_widget_message_video_player,'+root+' .tgme_widget_message_video_wrap',{element(e){if(active)for(const k of ['src','data-src','data-video','data-video-url','data-mp4','data-video-src','data-mp4-url'])add(e.getAttribute(k))}});
 await rw.transform(new Response(html)).body.pipeTo(new WritableStream({write(){}}));
 return matched===1&&Date.parse(at)===Date.parse(item.publishedAt)?refs:[];
}
export async function recoverMissing(sql){
 const [r]=await sql.unsafe('select midan_dispatch.claim_missing_regional_video_v1() as item');const i=r?.item;
 if(!i)return null;
 let refs=[];const expected=Number.isInteger(i.expectedCount)&&i.expectedCount>=1&&i.expectedCount<=30?i.expectedCount:1;
 if(/^(ISFMOISY|nahermedia|D24net|Euphrats_post|alkhabour|suhebb0)$/i.test(i.channel)&&/^[1-9][0-9]{0,11}$/.test(i.mid)){
 for(const path of [i.channel+'/'+i.mid+'?embed=1','s/'+i.channel+'?before='+(Number(i.mid)+1),i.channel+'/'+i.mid+'?embed=1&mode=tme',...(expected>1?['s/'+i.channel+'?before='+(Number(i.mid)+expected+2)]:[i.channel+'/'+i.mid+'?embed=1&mode=tme&single=1'])]){
  try{refs=await parseExact(await fetch('https://t.me/'+path,{headers:{accept:'text/html','user-agent':'Mozilla/5.0'},redirect:'manual',signal:AbortSignal.timeout(4500)}),i);if(refs.length===expected)break;refs=[]}catch{}
 }}
 const [done]=await sql.unsafe('select midan_dispatch.finish_missing_regional_video_v1($1::uuid,$2::text::jsonb) as state',[i.lease,JSON.stringify(refs)]);
 return {state:done?.state||'deferred',recoveredRefs:refs.length};
}

export async function recoverExpiredReference(sql,{fetcher=fetch,parser=parseExact}={}){
 const [r]=await sql.unsafe('select midan_dispatch.claim_regional_ref_refresh_v3() as item');const i=r?.item;
 if(!i)return null;
 let found=null;
 if(/^(ISFMOISY|nahermedia|D24net|Euphrats_post|alkhabour|suhebb0)$/i.test(i.channel)&&/^[1-9][0-9]{0,11}$/.test(i.mid)&&i.expectedCount===1){
  for(const path of [i.channel+'/'+i.mid+'?embed=1','s/'+i.channel+'?before='+(Number(i.mid)+1),i.channel+'/'+i.mid+'?embed=1&mode=tme']){
   try{const refs=await parser(await fetcher('https://t.me/'+path,{headers:{accept:'text/html','user-agent':'Mozilla/5.0'},redirect:'manual',signal:AbortSignal.timeout(4500)}),i);
    if(refs.length===1){const u=new URL(refs[0]);if(u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&u.href.length<=2048&&/(^|\.)(telegram-cdn\.org|telesco\.pe|telegram\.org|cdn-telegram\.org)$/i.test(u.hostname)){found=u.href;break;}}
   }catch{}
  }
 }
 const [done]=await sql.unsafe('select midan_dispatch.finish_regional_ref_refresh_v3($1::uuid,$2::text) as state',[i.lease,found]);
 return {state:done?.state||'deferred',operation:'reference_refresh',recoveredRefs:done?.state==='refreshed'?1:0};
}
