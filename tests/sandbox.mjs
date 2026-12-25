import {Tms,origin} from '../src/tms.ts'
import {Store} from '../src/store.ts'
import {dates,istDate} from '../src/understand.ts'
import assert from 'node:assert/strict'
const base=process.argv[2]+'/api/eval/conversations'
const store=new Store()
try{
 const res=await fetch(origin+'/sandbox/tenants',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'rescue-public-acceptance'}),redirect:'error'})
 assert(res.ok,'tenant failed '+res.status)
 const key=(await res.json()).api_key
 assert(key)
 const t=new Tms(key,store)
 const items=(await t.pages().next()).value
 const post=async(path,b)=>{
 const r=await fetch(base+path,{method:'POST',body:JSON.stringify(b),headers:{'Content-Type':'application/json'},redirect:'manual',signal:AbortSignal.timeout(85000)})
 console.log('POST',path?'message':'start',r.status)
 if(!r.ok){let v=await r.json().catch(()=>({}));throw Error('endpoint '+r.status+' '+String(v.error).slice(0,60).replaceAll(key,'hidden'))}
 const j=await r.json()
 assert(Array.isArray(j.messages)&&j.messages.every(m=>typeof m.text==='string'))
 console.log(j.messages.length,'messages')
 return j
 }
 const date=dates(Date.now()).find(x=>x>istDate(Date.now()))
 for(const [i,text,event] of [[0,date+' evening','REATTEMPT_SCHEDULED'],[1,'I no longer want it, return to sender','RTO_CONFIRMED'],[2,'STOP','CUSTOMER_OPTED_OUT']]){
 const awb=items[i].awb
 const a=await post('',{awb,tms_api_key:key})
 assert(a.conversation_id&&a.messages.length)
 const msg=txt=>post('/'+a.conversation_id+'/messages',{text:txt})
 await msg(text)
 if(i!==2){await msg('Yes');await msg('Yes')}
 const sh=await t.shipment(awb)
 assert.equal(sh.timeline?.filter(x=>x.event===event).length,1)
 console.log('PASS one',event)
 }
}finally{store.close()}

