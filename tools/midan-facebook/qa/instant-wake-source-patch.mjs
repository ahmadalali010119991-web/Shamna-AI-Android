// Reproducible, fail-closed edits of the three active PostgreSQL publisher modules.
export const hooks={
 'pg-sender.mjs':{
  before:" if(['indexed','tombstoned'].includes(r?.state)){",
  after:" if(r?.state==='indexed')await wakeFacebook(env,receipt.message_id);\n if(['indexed','tombstoned'].includes(r?.state)){"
 },
 'awareness-postgres.mjs':{
  before:"  return {status:result.state,slot,...(result.messageId?{messageId:result.messageId}:{})};",
  after:"  if(result.state==='sent')await wakeFacebook(env,result.messageId);\n  return {status:result.state,slot,...(result.messageId?{messageId:result.messageId}:{})};"
 },
 'rates-postgres.mjs':{
  before:"    });\n   }catch{out[kind]={state:'unavailable'};}",
  after:"    });\n    if(out[kind]?.state==='sent')await wakeFacebook(env,out[kind].messageId);\n   }catch{out[kind]={state:'unavailable'};}"
 }
};
export function patchModule(name,source){
 const hook=hooks[name];
 if(!hook||source.includes("import {wakeFacebook} from './instant-wake-sender.mjs';")||source.split(hook.before).length!==2)throw new Error('unexpected publisher module '+name);
 return "import {wakeFacebook} from './instant-wake-sender.mjs';\n"+source.replace(hook.before,hook.after);
}
