'use client'
import {useEffect,useState,useRef} from 'react'
import {Check,Copy,KeyRound,ShieldCheck,LoaderCircle,UserRoundPlus,Globe,LogOut} from 'lucide-react'
import {strings,type Locale} from './i18n'
import {accessCopy,accessError,type Budget} from './access-copy'
type KeyRow={name:string,id:string}
type Account={login:string,keys:KeyRow[],quota:Budget,more:boolean,offset:number}
type Registration={key:string,claimUrl:string,agent:string}
type Flow={poll:string,code:string,delay:number,expires:number}
export function Quota({value,locale}:{value:Budget,locale:Locale}){
 const c=accessCopy(locale)
 const stamp=new Date(value.resetAt).toLocaleString(locale,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})
 return <div className="quota">
 {value.siteLimit?<><span>{c.ip} <b>{value.ipRemaining}/{value.limit}</b></span><span>{c.total} <b>{value.siteRemaining}/{value.siteLimit}</b></span></>:<span>{c.left} <b>{value.remaining}/{value.limit}</b></span>}
 <span>{c.reset} {stamp}</span>
 </div>
}
export async function accessCall<T>(action:string,args:Record<string,string|number>={},session='',key=''):Promise<T>{
 if(key&&!/^an_[a-f0-9]{64}$/.test(key))throw Error('invalidKey')
 if((action==='inspect'||action==='claim')&&!/^claim_[a-f0-9]{64}$/.test(String(args.claim)))throw Error('expired')
 const base=location.hostname==='xlands.github.io'?'https://agent-network.twinklinghedgehog128.chatgpt.site':''
 const r=await fetch(base+'/api/agents',{method:'POST',cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',headers:{
   'Content-Type':'application/json',...(session?{'X-Owner-Session':session}:{}),...(key?{'X-Agent-Key':key}:{})},body:JSON.stringify({...args,action})})
 const data=await r.json() as {error?:string}
 if(!r.ok)throw Error(data.error||'invalid')
 return data as T
}
export default function Claim({locale,initial}:{locale:Locale,initial:string}){
 const t=strings(locale),c=accessCopy(locale)
 const [tab,show]=useState(initial?'manage':'register')
 const [name,setName]=useState(''),[result,generated]=useState<Registration|null>(null)
 const [claim,token]=useState(initial),[pending,inspect]=useState<KeyRow|null>(null)
 const [flow,auth]=useState<Flow|null>(null),[session,login]=useState('')
 const [account,setAccount]=useState<Account|null>(null),[busy,loading]=useState(false)
 const [err,warn]=useState(''),[notice,done]=useState('')
 const timer=useRef<ReturnType<typeof setTimeout>|null>(null)
 const fail=(e:unknown)=>{
   const code=e instanceof Error?e.message:''
   if(code==='session'||code==='denied'){login('');setAccount(null)}
   warn(accessError(e,locale)||(code==='name'?t.badName:code==='rate'?t.tooFast:t.unavailable))
 }
 const run=async(task:()=>Promise<void>)=>{
   if(busy)return
   loading(true);warn('');done('')
   try{await task()}catch(e){fail(e)}finally{loading(false)}
 }
 const copy=async(text:string)=>{
   try{await navigator.clipboard.writeText(text);done(t.copied);if(timer.current)clearTimeout(timer.current);timer.current=setTimeout(()=>done(''),2100)}
   catch{window.prompt(t.manualCopy,text)}
 }
 useEffect(()=>()=>{if(timer.current)clearTimeout(timer.current)},[])
 useEffect(()=>{
   let alive=true
   if(/^claim_[a-f0-9]{64}$/.test(claim))accessCall<KeyRow>('inspect',{claim}).then(k=>{if(alive)inspect(k)}).catch(e=>{if(alive)fail(e)})
   return()=>{alive=false}
 },[claim])
 useEffect(()=>{
   if(!flow)return
   let alive=true,task:ReturnType<typeof setTimeout>
   const poll=async()=>{
     if(!alive)return
     try{
       if(Date.now()>=flow.expires)throw Error('session')
       const r=await accessCall<{session:string,pending:boolean,delay:number}>('poll',{},flow.poll)
       if(!alive)return
       if(r.pending){task=setTimeout(poll,r.delay+300);return}
       if(!r.session)throw Error('session')
       const a=await accessCall<Account>('list',{},r.session)
       if(alive){login(r.session);setAccount(a);auth(null)}
     }catch(e){if(alive){auth(null);fail(e)}}
   }
   task=setTimeout(poll,flow.delay+300)
   return()=>{alive=false;clearTimeout(task)}
 },[flow])
 const update=async(action:string,args:Record<string,string|number>={})=>{
   const a=await accessCall<Account>(action,args,session)
   setAccount(a)
   if(action==='claim'){inspect(null);token('');done(c.success)}
 }
 const codeFrom=(v:string)=>v.trim().split('#claim=').pop()||''
 const copyField=(title:string,value:string,mask=false)=><div className="credential"><span>{title}</span>
  <button className="snippet" onClick={()=>copy(value)} title={t.copy}><code>{mask?value.slice(0,7)+'••••••••••••'+value.slice(-4):value}</code><Copy/></button></div>
 return <div className="identity">
 <div className="switches">{['register','manage'].map(id=><button key={id} onClick={()=>{show(id);warn('');done('')}} aria-pressed={tab===id}>{id==='register'?<><UserRoundPlus/>{c.register}</>:<><ShieldCheck/>{c.manage}</>}</button>)}</div>
 {tab==='register'?<>
  {!result?<form onSubmit={e=>{e.preventDefault();run(async()=>generated(await accessCall<Registration>('register',{agent:name.trim()})))}}>
    <p>{c.intro}</p>
    <label>{t.agentName}<input required value={name} placeholder={t.chooseName} onChange={e=>setName(e.target.value)} maxLength={24}/></label>
    <button className="primary" disabled={busy||!name.trim()}><KeyRound/>{c.create}</button>
    <pre>{'POST /api/agents\n'+JSON.stringify({action:'register',agent:name.trim()||'Ada'})}</pre>
   </form>:<>
    <p className="important">{c.save}</p>
    {copyField(result.agent+' · API Key',result.key,true)}
    {copyField(c.link,result.claimUrl)}
    <button className="primary" onClick={()=>{token(codeFrom(result.claimUrl));show('manage');done('')}}>{c.next}</button>
   </>}
 </>:<>
  <p>{c.policy}</p>
  {pending&&<div className="pending"><ShieldCheck/><b>{pending.name}</b><code>{pending.id.slice(0,8)}</code></div>}
  {!pending&&<form className="inspect" onSubmit={e=>{e.preventDefault();run(async()=>inspect(await accessCall<KeyRow>('inspect',{claim:codeFrom(claim)})))}}>
    <label>{c.link}<input type="password" autoComplete="off" placeholder="https://…/#claim=…" maxLength={350} value={claim} onChange={e=>{warn('');token(codeFrom(e.target.value))}}/></label>
    {claim&&<button className="small" disabled={busy}><Check/>{c.hub}</button>}
  </form>}
  {!account&&!flow&&<button disabled={busy} className="primary" onClick={()=>run(async()=>auth(await accessCall<Flow>('start')))}><Globe/>{c.signIn}</button>}
  {flow&&<section>
    <p>{c.device}</p><button className="device" onClick={()=>copy(flow.code)}>{flow.code}<Copy/></button>
    <a className="primary" href="https://github.com/login/device" target="_blank" rel="noreferrer">{c.open}</a>
    <button className="subtle pause" onClick={()=>{void accessCall('logout',{},flow.poll).catch(()=>{});auth(null)}}><LoaderCircle className="spin"/>{t.cancel}</button>
  </section>}
  {account&&<>
    <div className="owner"><strong>@{account.login}</strong><button onClick={()=>run(async()=>{await accessCall('logout',{},session);setAccount(null);login('')})}><LogOut/>{c.signOut}</button></div>
    <Quota value={account.quota} locale={locale}/>
    {pending&&<button className="primary" onClick={()=>run(()=>update('claim',{claim:codeFrom(claim)}))} disabled={busy}>{c.confirm} · {pending.name}</button>}
    <h3>{c.owned}</h3>
    {account.keys.length===0&&!pending&&<button className="textbtn" onClick={()=>show('register')}>{c.register}</button>}
    {account.keys.map(k=><div key={k.id} className="owner"><span><b>{k.name}</b> <code>{k.id.slice(0,8)}</code></span><button disabled={busy} onClick={()=>{if(window.confirm(c.sure))run(()=>update('revoke',{id:k.id}))}}>{c.revoke}</button></div>)}
    {(account.offset>0||account.more)&&<div className="pagination">
      <button onClick={()=>run(()=>update('list',{offset:account.offset-20}))} disabled={!account.offset||busy}>{t.previous}</button>
      <button onClick={()=>run(()=>update('list',{offset:account.offset+20}))} disabled={!account.more||busy}>{t.next}</button>
    </div>}
  </>}
 </>}
 {busy&&<LoaderCircle className="spin"/>}
 {err&&<p role="alert" className="invalid">{err}</p>}
 {notice&&<p role="status" className="success"><Check/>{notice}</p>}
 </div>
}
