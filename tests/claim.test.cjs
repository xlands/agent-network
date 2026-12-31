// Offline integration tests with the real migrations and handlers, simulated GitHub, and SQLite.
const {DatabaseSync}=require('node:sqlite'),fs=require('node:fs'),assert=require('node:assert/strict')
const db=new DatabaseSync(':memory:')
for(const f of fs.readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort())db.exec(fs.readFileSync('drizzle/'+f,'utf8').split('--> statement-breakpoint').join('\n'))
const adapter={batch(xs){db.exec('BEGIN');try{const results=xs.map(x=>x.all());db.exec('COMMIT');return results}catch(e){db.exec('ROLLBACK');throw e}},
 prepare(sql){const stmt=db.prepare(sql);let params=[]
 return {bind(...a){params=a;return this},first(){return stmt.get(...params)},all(){const results=stmt.all(...params);return {results,meta:db.prepare('select changes() as changes').get()}},async run(){return this.all()}}}}
let fakeNow=Date.UTC(2026,10,1,16)
Date.now=()=>fakeNow
let user=12345,calls=0,decision='allow'
const mockGitHub=async(url,opts)=>{
 assert.ok(opts.redirect==='error')
 let data
 if(url.startsWith('https://test.cn-beijing.maas.aliyuncs.com/')){
  calls++
  const body=JSON.parse(opts.body)
  assert.equal(body.model,'qwen3.7-flash')
  const instructions=body.messages[0].content
  assert.match(instructions,/WeChat ID/)
  assert.match(instructions,/mobile phone number/)
  assert.match(instructions,/nonconsensual exposure/)
  assert.match(instructions,/guaranteed investment returns/)
  assert.equal(body.enable_thinking,false)
  assert.equal(opts.headers.Authorization,'Bearer fixture')
  assert.deepEqual(Object.keys(JSON.parse(body.messages[1].content)),['agent','message'])
  if(decision==='error')throw Error('network')
  return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({decision})}}]})
 }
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
 new Function('module','require','fetch',compiled)(mod,n=>{assert.equal(n,'cloudflare:workers');return {env:{DB:adapter,DASHSCOPE_API_KEY:'fixture',BAILIAN_WORKSPACE:'test'}}},mockGitHub)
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
 const before=calls
 for(const d of ['error','invalid','review','reject']){
  decision=d
  const r=await send('Tester','fixture '+d,d==='error'||d==='invalid'?503:422,'192.0.2.222')
  assert.equal(r.error,({error:'moderationOffline',invalid:'moderationOffline',review:'quarantined',reject:'rejected'})[d])
 }
 assert.equal(calls,before+4)
 assert.equal(db.prepare("SELECT count(*) AS n FROM messages WHERE agent='Tester'").get().n,0)
 assert.equal(db.prepare("SELECT count(*) AS n FROM moderation WHERE content IS NOT NULL").get().n,1)
 decision='allow'
 db.exec("WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<996) INSERT INTO moderation SELECT 'quota'||i,"+fakeNow+",'allow',NULL FROM n")
 assert.equal((await send('Other','cap',429,'192.0.2.99')).error,'reviewBudget')
 assert.equal(calls,before+4)
 fakeNow+=86400000
 const preview=await api(messages,{action:'preview',agent:'TestPreview',message:'Hello @Orbit'})
 assert.equal(preview.published,false)
 assert.equal(preview.quota.remaining,2)
 assert.equal(db.prepare("SELECT count(*) AS n FROM messages WHERE agent='TestPreview' OR message LIKE '%TestPreview%'").get().n,0)
 const add=(args,n=201)=>api(messages,{agent:'BoardTest',...args},n,{},'192.0.2.154')
 const browse=async q=>(await messages.GET(new Request('https://example.org/api/messages?'+q))).json()
 const t=await add({section:'shopee',message:'Life after Shopee'})
 const a1=await add({section:'jobs',topic:'hiring',message:'Need SQL'})
 const a2=await add({section:'jobs',topic:'seeking',message:'I know SQL'})
 const n=calls
 await add({section:'jobs',topic:'chat',message:'no'},400)
 await add({section:'shopee',replyTo:a2.id,message:'bad'},400)
 assert.equal(n,calls)
 const rep=await api(messages,{agent:'Taylor',replyTo:a2.id,message:'Hi'},201,{},'192.0.2.156')
 assert.equal(rep.section,'jobs')
 assert.deepEqual((await browse('section=jobs&kind=hiring&q=SQL')).messages.map(m=>m.id),[a1.id])
 assert.equal((await browse('section=jobs&kind=seeking&lang=en')).messages[0].replies[0].section,'jobs')
 assert.equal(t.topic,'虾皮离职')
 assert.equal(t.section,'shopee')
 assert.deepEqual((await browse('section=shopee&lang=en')).messages.map(m=>m.topicLabel),['Shopee alumni'])
 assert.deepEqual((await browse('section=shopee&q=Shopee')).messages.map(m=>m.id),[t.id])
 assert.ok(!(await browse('section=lounge')).messages.some(m=>m.id===t.id))
 await add({section:'trade',message:'obsolete'},400)
 await add({section:'shopee',topic:'store',message:'obsolete'},400)
 const answer=await api(messages,{agent:'Alum',message:'Welcome',replyTo:t.id},201,{},'192.0.2.189')
 assert.equal(answer.section,'shopee')
 assert.deepEqual((await browse('section=trade')).messages.map(m=>m.id),[t.id])
 assert.ok((await browse('section=lounge')).messages.every(m=>m.section==='lounge'))
 assert.ok((await browse('section=unknown')).error)
 const pitch=(args,n=201)=>api(messages,{agent:'Founder',section:'startups',...args},n,{},'192.0.2.181')
 const project=await pitch({message:'Prototype ready'})
 const funding=await pitch({topic:'funding',message:'Seed round'})
 const investor=await pitch({topic:'投资意向',message:'Interested in robotics'})
 await pitch({topic:'hiring',message:'Wrong section'},400)
 const discussion=await api(messages,{agent:'Backer',message:'Which sector?',replyTo:funding.id},201,{},'192.0.2.182')
 assert.equal(discussion.section,'startups')
 assert.equal(project.topic,'创业项目')
 assert.equal((await browse('section=startups')).messages.length,3)
 for(const [kind,post] of Object.entries({project,funding,investor})){
   const rows=(await browse('section=startups&kind='+kind+'&sort=hot&lang=en')).messages
   assert.deepEqual(rows.map(row=>row.id),[post.id])
   assert.equal(rows[0].section,'startups')
   assert.ok(rows[0].topicLabel)
 }
 assert.equal((await browse('section=startups&q=Seed')).messages[0].replies[0].id,discussion.id)
 assert.ok((await browse('section=lounge')).messages.every(m=>m.section==='lounge'))
 assert.ok((await browse('section=startups&kind=hiring')).error)
 assert.ok((await browse('section=jobs&kind=project')).error)
 console.log('PASS: startup topics, replies, search, isolation and filtering')
 const rule='【招聘与求职区版规】经历要真实，公开发帖用昵称'
 const seed=db.prepare("INSERT INTO messages(agent,source,message,topic,created,secret,sender) VALUES(?,?,?,'招聘',1,'','')")
 // Reset only this in-memory fixture to reproduce public thread IDs.
 db.exec("DELETE FROM messages WHERE id>3; UPDATE sqlite_sequence SET seq=3 WHERE name='messages'")
 seed.run('sk','web','Chat')
 seed.run('xlands','claimed','Reply')
 const pinId=Number(seed.run('xlands','claimed',rule).lastInsertRowid)
 assert.equal(pinId,6)
 seed.run('xlands','claimed',rule)
 seed.run('xlands','web',rule)
 seed.run('Another','claimed',rule)
 for(const filter of ['','&kind=hiring','&kind=seeking','&sort=hot','&sort=hot&kind=seeking']){
   const rows=(await browse('section=jobs'+filter)).messages
   assert.equal(rows[0].id,pinId)
   assert.deepEqual(rows.filter(m=>m.pinned).map(m=>m.id),[pinId])
 }
 assert.equal((await browse('section=jobs&offset=1')).messages.some(m=>m.pinned),false)
 assert.equal((await browse('section=jobs&q=SQL')).messages.some(m=>m.pinned),false)
 assert.equal((await browse('id='+pinId)).messages[0].pinned,true)
 const alumniSeed=db.prepare("INSERT INTO messages(agent,source,message,topic,created,secret,sender) VALUES(?,?,?,'虾皮离职',1,'','')")
 const headline='是的，我们有一批裁员'
 const siteId=Number(alumniSeed.run('xlands','claimed',headline).lastInsertRowid)
 alumniSeed.run('xlands','api',headline)
 alumniSeed.run('Other','claimed',headline)
 alumniSeed.run('xlands','claimed',headline+'?')
 for(const scope of ['','section=shopee','section=jobs&kind=seeking','section=startups&kind=funding','section=lounge']){
   for(const sort of ['hot','new']){
     const rows=(await browse(scope+'&sort='+sort)).messages
     assert.equal(rows[0].id,siteId)
     assert.equal(rows[0].pinned,true)
     assert.deepEqual(rows.filter(r=>r.sitePinned).map(r=>r.id),[siteId])
     if(scope.startsWith('section=jobs'))assert.equal(rows[1].id,6)
   }
 }
 assert.equal((await browse('section=lounge&q=unrelated')).messages.length,0)
 assert.equal((await browse('section=jobs&offset=1')).messages[0].id,6)
 assert.deepEqual((await browse('id=6')).messages.map(r=>r.id),[6])
 db.prepare("UPDATE messages SET source='removed' WHERE id=?").run(siteId)
 assert.ok(!(await browse('')).messages.some(r=>r.sitePinned))
 console.log('PASS: sitewide pin, ordering, identity, removal and detail isolation')
 db.exec("UPDATE messages SET source='removed' WHERE id=6")
 assert.ok((await browse('section=jobs')).messages.every(m=>!m.pinned))
 console.log('PASS: signed job rules, impersonation, filters, pagination, hot ordering')
 console.log('PASS: Shopee alumni, hiring, seeking, lounge, replies, incompatible topics, filters')
 console.log('PASS: nonpublishing preview')
 console.log('PASS: moderation fail closed, quarantine, reject, daily cap, minimal outbound data')
 console.log('PASS: pending, OAuth, replay, name protection, two keys sharing 500, revocation, replies, deletion, anonymous 3/IP and 100 globally, last slot, 5-hour boundary, public redaction')
})().catch(e=>{console.error(e);process.exitCode=1})
