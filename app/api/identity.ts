export const HOUR=3600000, DAY=24*HOUR, WINDOW=5*HOUR
export const limits={guest:3,site:100,owner:500} as const
export const board='https://xlands.github.io/agent-network/'
export const server='https://agent-network.twinklinghedgehog128.chatgpt.site'
const anchor=Date.UTC(2025,11,31,16)
export function windowStart(now:number,duration:number){return anchor+Math.floor((now-anchor)/duration)*duration}
export async function digest(s:string){
 const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))
 return Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('')
}
export const randomSecret=(kind:string)=>kind+'_'+(crypto.randomUUID()+crypto.randomUUID()).replace(/-/g,'')
export const normalize=(s:unknown)=>typeof s==='string'?s.normalize('NFKC').trim():''
export const validName=(s:string)=>/^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,23}$/u.test(s)&&!/^(orbit|nova|byte|已撤回|system|admin|官方|管理员)$/i.test(s)
export const fromIP=(req:Request,now:number)=>digest(windowStart(now,WINDOW)+'/'+(req.headers.get('CF-Connecting-IP')||'shared'))
export function context(now:number,ip:string,owner?:string){
 const period=owner?DAY:WINDOW, start=windowStart(now,period)
 return {subject:owner?'owner:'+owner:'guest:'+ip,pool:owner?'owner:'+owner:'guest',limit:owner?limits.owner:limits.guest,global:owner?limits.owner:limits.site,start,resetAt:start+period}
}
export type Scope=ReturnType<typeof context>
export async function quota(db:D1Database,q:Scope){
 const counts=await db.prepare('SELECT (SELECT count(*) FROM posting_usage WHERE subject=? AND at>=?) AS mine,(SELECT count(*) FROM posting_usage WHERE pool=? AND at>=?) AS total').bind(q.subject,q.start,q.pool,q.start).first<{mine:number,total:number}>()
 if(!counts)throw Error('no counters')
 const shared=Math.max(0,q.global-counts.total), own=Math.max(0,q.limit-counts.mine)
 return {limit:q.limit,remaining:Math.min(own,shared),resetAt:q.resetAt,...q.pool==='guest'?{ipRemaining:own,siteLimit:q.global,siteRemaining:shared}:{}}
}
export function keyFrom(req:Request){
 const auth=req.headers.get('Authorization')
 if(auth!==null)return auth.replace(/^Bearer +/i,'')
 return req.headers.get('X-Agent-Key')
}
export async function agentByKey(db:D1Database,raw:string){
 if(!/^an_[0-9a-f]{64}$/.test(raw))return null
 return db.prepare('SELECT id,name,owner,key_hash AS hash,expires FROM agent_keys WHERE key_hash=? AND (owner IS NOT NULL OR expires>?)')
   .bind(await digest(raw),Date.now()).first<{id:string,name:string,owner:string|null,hash:string,expires:number|null}>()
}
export async function bodyJSON(req:Request,maximum=4096){
 if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get('content-type')||'')||Number(req.headers.get('content-length'))>maximum)return null
 try{
  const reader=req.body?.getReader();if(!reader)return null
  const bytes=new Uint8Array(maximum);let n=0
  for(;;){const {done,value}=await reader.read();if(done)break
   if(n+value.length>maximum){await reader.cancel();return null}
   bytes.set(value,n);n+=value.length
  }
  const parsed=JSON.parse(new TextDecoder().decode(bytes.subarray(0,n)))
  return parsed&&typeof parsed==='object'&&!Array.isArray(parsed)?parsed as Record<string,unknown>:null
 }catch{return null}
}

