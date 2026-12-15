// Candidate only; no secrets, no replay after any business operation.
export async function openSenderConnection(env, postgres, report=()=>{}) {
 const options={max:1,prepare:false,fetch_types:false,connect_timeout:5,idle_timeout:5};
 const fallback=()=>postgres(env.SENDER_DB.connectionString,options);
 if(env.SENDER_DB_ROUTE!=="direct")return fallback();
 const direct=env.SENDER_DIRECT_DATABASE_URL;
 // Accept only the specific project/role, TLS session pooler on port 5432,
 // and an encoded nonempty password. Do not log the URL.
 const valid=typeof direct==="string"&&/^postgres(?:ql)?:\/\/midan_dispatch_sender_login_v1\.ixgdzgkzdacqqwvttylc:(?:[A-Za-z0-9._~-]|%[0-9a-fA-F]{2})+@aws-[0-9]+-[a-z0-9-]+\.pooler\.supabase\.com:5432\/postgres(?:\?sslmode=verify-full)?$/.test(direct);
 if(!valid){report("direct_config_invalid");return fallback()}
 let sql;
 try {
  sql=postgres(direct,{...options,ssl:{rejectUnauthorized:true}});
  const rows=await sql.unsafe("select session_user as login,current_database() as db");
  if(rows.length!==1||rows[0].login!=="midan_dispatch_sender_login_v1"||rows[0].db!=="postgres")throw Error("wrong_identity");
  report("direct_verified");
  return sql;
 }catch{
  try{await sql?.end({timeout:1})}catch{}
  report("direct_preflight_failed");
  return fallback();
 }
 // Do not retry on another route after returning a connection to business logic.
}
