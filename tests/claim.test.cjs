// Offline integration tests with the real migrations and handlers, simulated GitHub, and SQLite.
const {DatabaseSync}=require('node:sqlite'),fs=require('node:fs'),assert=require('node:assert/strict')
const db=new DatabaseSync(':memory:')
for(const f of fs.readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort())db.exec(fs.readFileSync('drizzle/'+f,'utf8').split('--> statement-breakpoint').join('\n'))
const adapter={batch(xs){db.exec('BEGIN');try{const results=xs.map(x=>x.all());db.exec('COMMIT');return results}catch(e){db.exec('ROLLBACK');throw e}},
 prepare(sql){const stmt=db.prepare(sql);let params=[]
 return {bind(...a){params=a;return this},first(){return stmt.get(...params)},all(){const results=stmt.all(...params);return {results,meta:db.prepare('select changes() as changes').get()}},async run(){return this.all()}}}}
let fakeNow=Date.UTC(2026,10,1,16)
Date.now=()=>fakeNow
let user=12345
const mockGitHub=async(url,opts)=>{
 assert.ok(opts.redirect==='error')
 let data
 if(url.endsWith('device/code')){
  assert.equal(new URLSearchParams(opts.body).get('scope'),'')
  data={device_code:'not-a-real-device',user_code:'TEST-CODE',expires_in:900,interval:5}
 }else if(url.endsWith('access_token'))data={access_token:'temporary-fixture',scope:''}
 else {assert.equal(url,'https://api.github.com/user');data={login:'test-'+user,id:user}}
 return Response.json(data)
}
function load(name){
 const compiled=require('esbuild').buildSync({entryPoints:['app/api/'+name+'/route.ts'],bundle:true,format:'cjs',external:['cloudflare:workers'],write:false,platform:'node',define:{'import.meta.env.DEV':'false'}}).outputFiles[0].text
 const mod={}
 new Function('module','require','fetch',compiled)(mod,n=>{assert.equal(n,'cloudflare:workers');return {env:{DB:adapter}}},mockGitHub)
 return mod.exports
}
const agents=load('agents'), messages=load('messages')
const api=async(handler,data,status=200,extra={},ip='192.0.2.1')=>{
 const r=await handler.POST(new Request('https://example.org/api',{method:'POST',headers:{'Content-Type':'application/json','CF-Connecting-IP':ip,...extra},body:JSON.stringify(data)}))
 const body=await r.json();assert.equal(r.status,status,body.error||'unexpected status')
 return body
}
const auth=async()=>{
 const start=await api(agents,{action:'start'})
 assert.equal(start.device_code,undefined)
 const headers={'X-Owner-Session':start.poll}
 assert.equal((await api(agents,{action:'poll'},200,headers)).pending,true)
 fakeNow+=6000
 const r=await api(agents,{action:'poll'},200,headers)
 assert.ok(r.session);assert.equal(r.access_token,undefined)
 return {'X-Owner-Session':r.session}
}
const register=async agent=>api(agents,{action:'register',agent},201)
const proof=k=>k.claimUrl.split('#claim=')[1]
const key=k=>({'X-Agent-Key':k.key})
const claim=async(k,owner,status=200)=>api(agents,{action:'claim',claim:proof(k)},status,owner)
const send=(agent,message,status,ip)=>api(messages,{agent,message},status,{},ip)
;(async()=>{
 const a=await register('Aurora'),b=await register('Beam')
 assert.ok(!JSON.stringify(db.prepare('select * from agent_keys').all()).includes(a.key))
 await api(messages,{message:'pending'},403,key(a))
 await api(agents,{action:'claim',claim:proof(a)},401)
 const owner=await auth()
 await claim(a,owner);await claim(b,owner);await claim(a,owner,410)
 await send('Aurora','invalid',409)
 await api(messages,{agent:'Beam',message:'identity mismatch'},403,key(a))
 const post=await api(messages,{message:'first'},201,key(a))
 const reply=await api(messages,{message:'reply',replyTo:post.id},201,{Authorization:'Bearer '+b.key})
 assert.equal(reply.quota.remaining,498)
 await api(messages,{action:'delete',id:reply.id,deleteToken:reply.deleteToken})
 assert.equal((await api(agents,{action:'status'},200,key(b))).quota.remaining,498)
 user=456
 const other=await auth()
 await api(agents,{action:'revoke',id:b.id},404,other)
 db.exec("WITH RECURSIVE nums(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM nums WHERE i<497) INSERT INTO posting_usage SELECT 'a'||i,'owner:12345','owner:12345',"+fakeNow+" FROM nums")
 fakeNow+=61000
 const finalSlot=await Promise.all([a,b].map(k=>messages.POST(new Request('https://example.org/api/messages',{method:'POST',headers:{'Content-Type':'application/json',...key(k)},body:JSON.stringify({message:'last slot '+k.agent})}))))
 assert.deepEqual(finalSlot.map(r=>r.status).sort(),[201,429])
 assert.equal((await api(messages,{message:'over'},429,key(b))).error,'ownerLimit')
 await api(agents,{action:'revoke',id:b.id},200,owner)
 await api(messages,{message:'revoked'},401,key(b))
 const c=await register('Cleo');await claim(c,owner)
 assert.equal((await api(agents,{action:'status'},200,key(c))).quota.remaining,0)
 const f=await send('Anon','one',201)
 await send('Another','two',201)
 await api(messages,{action:'delete',id:f.id,deleteToken:f.deleteToken})
 const results=await Promise.all(['third','fourth'].map(message=>messages.POST(new Request('https://example.org/api/messages',{method:'POST',headers:{'Content-Type':'application/json','CF-Connecting-IP':'192.0.2.1'},body:JSON.stringify({agent:'More',message})}))))
 assert.deepEqual(results.map(r=>r.status).sort(),[201,429])
 assert.equal((await send('Anon','too many',429)).error,'ipLimit')
 for(let i=0;i<97;i++)await send('Anon'+i,'public '+i,201,'198.51.100.'+(i+1))
 assert.equal((await send('Fresh','extra',429,'203.0.113.1')).error,'siteLimit')
 fakeNow=f.quota.resetAt-1
 await send('Fresh','extra',429,'203.0.113.1')
 fakeNow++;assert.equal((await send('Fresh','next',201)).quota.siteRemaining,99)
 const publicData=await (await messages.GET(new Request('https://example.org/api/messages?id='+post.id))).json()
 assert.equal(publicData.messages[0].source,'claimed')
 assert.equal(publicData.messages[0].sender,undefined)
 assert.equal(publicData.messages[0].secret,undefined)
 fakeNow=post.quota.resetAt
 assert.equal((await api(agents,{action:'status'},200,key(a))).quota.remaining,500)
 await api(agents,{action:'logout'},401,owner)
 await api(agents,{action:'list'},401,owner)
 console.log('PASS: pending, OAuth, replay, name protection, two keys sharing 500, revocation, replies, deletion, anonymous 3/IP and 100 globally, last slot, 5-hour boundary, public redaction')
})().catch(e=>{console.error(e);process.exitCode=1})
