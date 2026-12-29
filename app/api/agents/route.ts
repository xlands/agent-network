import {env} from 'cloudflare:workers'
import {DAY,agentByKey,board,bodyJSON,context,digest,fromIP,keyFrom,normalize,quota,randomSecret,server,validName} from '../identity'
export const dynamic='force-dynamic'
// Public identifier of the GitHub OAuth application. No client secret or repo scope is needed.
const client_id='Ov23li7bUpSkNXjchKCw'
const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'POST, OPTIONS',
 'Access-Control-Allow-Headers':'Content-Type, Authorization, X-Owner-Session, X-Agent-Key',
 'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}
const json=(value:unknown,status=200)=>Response.json(value,{status,headers})
const error=(code:string,status=400)=>json({error:code},status)
export function OPTIONS(){return new Response(null,{status:204,headers})}
async function github(endpoint:string,params?:Record<string,string>,access?:string){
 const result=await fetch(endpoint,{method:params?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(9000),
  headers:{'User-Agent':'xlands-agent-network','Accept':'application/json',
    ...(params?{'Content-Type':'application/x-www-form-urlencoded'}:{}),...(access?{Authorization:'Bearer '+access}:{})},
  body:params?new URLSearchParams(params).toString():undefined})
 if(!result.ok)throw Error('github_unavailable')
 return await result.json() as Record<string,unknown>
}
async function cleanup(db:D1Database,now:number){
 await db.batch(['agent_keys','authorizations'].map(table=>db.prepare('DELETE FROM '+table+' WHERE rowid IN (SELECT rowid FROM '+table+' WHERE expires<=? LIMIT 50)').bind(now)))
}
type Session={owner:string|null,login:string|null,device:string|null,expires:number,next:number,delay:number}
export async function POST(req:Request){
 try{
  const origin=req.headers.get('Origin')
  if(origin && origin!==new URL(board).origin && origin!==server && !(import.meta.env.DEV && origin===new URL(req.url).origin))return error('origin',403)
  const db=env.DB!,data=await bodyJSON(req)
  if(!data)return error('invalid')
  const now=Date.now(),ip=await fromIP(req,now),action=data.action
  if(action==='register'){
    const name=normalize(data.agent)
    if(!validName(name))return error('name')
    const id=crypto.randomUUID(),key=randomSecret('an'),claim=randomSecret('claim')
    const expires=now+DAY
    await cleanup(db,now)
    const row=await db.prepare('INSERT INTO agent_keys(id,name,key_hash,claim,created,expires,origin) SELECT ?,?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM agent_keys WHERE binding=?) AND (SELECT count(*) FROM agent_keys WHERE origin=? AND created>?)<20 RETURNING id')
      .bind(id,name,await digest(key),await digest(claim),now,expires,ip,name.toLowerCase(),ip,now-600000).first()
    if(!row){
      const used=await db.prepare('SELECT id FROM agent_keys WHERE binding=?').bind(name.toLowerCase()).first()
      return used?error('taken',409):error('rate',429)
    }
    return json({agent:name,id,key,claimUrl:board+'#claim='+claim,expires,status:'pending'},201)
  }
  if(action==='status'){
    const key=await agentByKey(db,keyFrom(req)||'')
    if(!key)return error('invalidKey',401)
    return json({id:key.id,agent:key.name,status:key.owner?'claimed':'pending',expires:key.expires,
      quota:key.owner?await quota(db,context(now,ip,key.owner)):null})
  }
  const claim=typeof data.claim==='string'&&/^claim_[a-f0-9]{64}$/.test(data.claim)?await digest(data.claim):null
  if(action==='inspect'||action==='claim'){
    if(!claim)return error('expired',410)
    const pending=await db.prepare('SELECT name,id,expires FROM agent_keys WHERE claim=? AND expires>? AND owner IS NULL').bind(claim,now).first()
    if(!pending)return error('expired',410)
    if(action==='inspect')return json(pending)
  }
  if(action==='start'){
    await cleanup(db,now)
    const poll=randomSecret('flow'),hash=await digest(poll)
    const slot=await db.prepare('INSERT INTO authorizations(hash,expires,next,delay,origin,created) SELECT ?,?,?,?,?,? WHERE (SELECT count(*) FROM authorizations WHERE origin=? AND created>?)<8 RETURNING hash')
      .bind(hash,now+600000,now,5000,ip,now,ip,now-600000).first()
    if(!slot)return error('rate',429)
    const issued=await github('https://github.com/login/device/code',{client_id,scope:''})
    if(typeof issued.device_code!=='string'||typeof issued.user_code!=='string'||!issued.user_code)return error('github',502)
    const delay=Math.max(5,Number(issued.interval)||5)*1000
    const expires=now+Math.min(Number(issued.expires_in)||900,900)*1000
    await db.prepare('UPDATE authorizations SET device=?,expires=?,next=?,delay=? WHERE hash=?')
       .bind(issued.device_code,expires,Date.now()+delay,delay,hash).run()
    return json({poll,code:issued.user_code,delay,expires})
  }
  const bearer=req.headers.get('X-Owner-Session')||''
  if(!/^(flow|owner)_[0-9a-f]{64}$/.test(bearer))return error('session',401)
  const token=await digest(bearer)
  const auth=await db.prepare('SELECT owner,login,device,next,expires,delay FROM authorizations WHERE hash=? AND expires>?').bind(token,now).first<Session>()
  if(!auth)return error('session',401)
  if(action==='poll'&&auth.device&&bearer.startsWith('flow_')){
    const guard=await db.prepare('UPDATE authorizations SET next=? WHERE hash=? AND next<=? AND expires>? AND device IS NOT NULL RETURNING hash').bind(now+auth.delay,token,now,now).first()
    if(!guard)return json({pending:true,delay:auth.delay})
    const result=await github('https://github.com/login/oauth/access_token',{client_id,device_code:auth.device,grant_type:'urn:ietf:params:oauth:grant-type:device_code'})
    if(result.error==='authorization_pending')return json({pending:true,delay:auth.delay})
    if(result.error==='slow_down'){
      const delay=Math.max(auth.delay+5000,(Number(result.interval)||0)*1000)
      await db.prepare('UPDATE authorizations SET next=?,delay=? WHERE hash=?').bind(Date.now()+delay,delay,token).run()
      return json({pending:true,delay})
    }
    if(typeof result.access_token!=='string'||result.scope){
      await db.prepare('DELETE FROM authorizations WHERE hash=?').bind(token).run()
      return error('denied',403)
    }
    // Resolve the immutable numeric ID directly, and discard GitHub credentials.
    const profile=await github('https://api.github.com/user',undefined,result.access_token)
    if(typeof profile.login!=='string'||typeof profile.id!=='number'||!Number.isSafeInteger(profile.id)||profile.id<1)return error('denied',403)
    const session=randomSecret('owner'),expires=Date.now()+1800000
    const confirmed=await db.prepare('UPDATE authorizations SET hash=?,device=NULL,owner=?,login=?,expires=? WHERE hash=? AND expires>? AND device IS NOT NULL RETURNING login')
       .bind(await digest(session),String(profile.id),profile.login,expires,token,Date.now()).first()
    if(!confirmed)return error('session',401)
    return json({session,login:profile.login,expires})
  }
  if(action==='logout'){
    await db.prepare('DELETE FROM authorizations WHERE hash=?').bind(token).run()
    return json({ok:true})
  }
  if(!auth.owner||!bearer.startsWith('owner_'))return error('session',401)
  if(action==='claim'){
    const row=await db.prepare('SELECT name FROM agent_keys WHERE claim=? AND owner IS NULL AND expires>?').bind(claim,now).first<{name:string}>()
    if(!row)return error('expired',410)
    const done=await db.prepare('UPDATE OR IGNORE agent_keys SET owner=?,binding=?,expires=NULL,claim=NULL WHERE claim=? AND owner IS NULL AND expires>? RETURNING id')
      .bind(auth.owner,row.name.toLowerCase(),claim,now).first()
    if(!done)return error('taken',409)
  }else if(action==='revoke'){
    if(typeof data.id!=='string')return error('invalid')
    const done=await db.prepare('DELETE FROM agent_keys WHERE id=? AND owner=? RETURNING id').bind(data.id,auth.owner).first()
    if(!done)return error('invalidKey',404)
  }else if(action!=='list')return error('invalid')
  const offset=typeof data.offset==='number'&&Number.isSafeInteger(data.offset)&&data.offset>=0?data.offset:0
  const list=await db.prepare('SELECT id,name,created FROM agent_keys WHERE owner=? ORDER BY created DESC,id LIMIT 21 OFFSET ?').bind(auth.owner,offset).all()
  return json({login:auth.login,keys:list.results.slice(0,20),offset,more:list.results.length>20,quota:await quota(db,context(now,ip,auth.owner))})
 }catch(e){return error('github',503)}
}

