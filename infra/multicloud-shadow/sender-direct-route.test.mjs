import {openSenderConnection} from "./sender-direct-route.mjs";
import assert from "node:assert/strict";
async function runRouteTests() {
 const tests=[];
 const url="postgresql://midan_dispatch_sender_login_v1.ixgdzgkzdacqqwvttylc:test-only@aws-0-eu-central-1.pooler.supabase.com:5432/postgres?sslmode=verify-full";
 async function trial(name,route,uri,behavior,expected){
  let constructed=[],closed=0,probes=0;const opts=[];
  const pg=(s,o)=>{constructed.push(s===url?"direct":s==="test-hyperdrive"?"hyperdrive":"other");opts.push(o);return {kind:constructed.at(-1),unsafe:async()=>{probes++;if(behavior==="fail")throw Error("synthetic");return [{login:behavior==="wrong"?"other":"midan_dispatch_sender_login_v1",db:"postgres"}]},end:async()=>{closed++}}};
  const res=await openSenderConnection({SENDER_DB_ROUTE:route,SENDER_DIRECT_DATABASE_URL:uri,SENDER_DB:{connectionString:"test-hyperdrive"}},pg);
  tests.push({name,pass:res.kind===expected.route&&constructed.length===expected.connections&&closed===expected.closed&&probes===expected.probes&&(!expected.tls||opts[0].ssl?.rejectUnauthorized===true)});
 }
 await trial("unchanged default",undefined,url,"ok",{route:"hyperdrive",connections:1,closed:0,probes:0});
 await trial("direct verified","direct",url,"ok",{route:"direct",connections:1,closed:0,probes:1,tls:true});
 await trial("preflight network error","direct",url,"fail",{route:"hyperdrive",connections:2,closed:1,probes:1});
 await trial("identity mismatch","direct",url,"wrong",{route:"hyperdrive",connections:2,closed:1,probes:1});
 await trial("missing credential","direct",undefined,"ok",{route:"hyperdrive",connections:1,closed:0,probes:0});
 await trial("wrong host","direct",url.replace("pooler.supabase.com","example.invalid"),"ok",{route:"hyperdrive",connections:1,closed:0,probes:0});
 await trial("wrong role","direct",url.replace("midan_dispatch_sender_login_v1","postgres"),"ok",{route:"hyperdrive",connections:1,closed:0,probes:0});
 await trial("wrong pool mode","direct",url.replace(":5432",":6543"),"ok",{route:"hyperdrive",connections:1,closed:0,probes:0});
 await trial("unsafe SSL mode","direct",url.replace("verify-full","disable"),"ok",{route:"hyperdrive",connections:1,closed:0,probes:0});
 await trial("wrong project","direct",url.replace("ixgdzgkzdacqqwvttylc","wrong-project"),"ok",{route:"hyperdrive",connections:1,closed:0,probes:0});
 return {passed:tests.filter(t=>t.pass).length,total:tests.length,tests};
}
const result=await runRouteTests();console.log(JSON.stringify(result));assert.equal(result.passed,result.total);
