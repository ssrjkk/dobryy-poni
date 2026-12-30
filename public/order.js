import {$,api,h,dateText,money,icon,toast} from './ui.js'
import {timeline,quoteState,breakdown,copyLink} from './room-ui.js'
const key=location.hash.slice(1)
const steps=['Новый','Подтверждён','Готовится','Готов','Выдан']
const chat=$('#customer-chat')
let previous='',busy=false
function showRoom(o){
 const closed=['Выдан','Отменён'].includes(o.status)
 const q=o.quote
 const pending=q?.state==='waiting'
 $('#status').innerHTML=`<div class="spread"><div><small>${o.demo?'Тестовая заявка':'Личная страница'}</small><h1>Заказ №${o.id}</h1></div><div><b>${dateText(o.day,true)}</b><p>${o.delivery?'Доставка':'Самовывоз'}${o.time?' · '+h(o.time)+' МСК':''}</p></div></div>
 ${o.status==='Отменён'?'<h2>Заказ отменён</h2>':`<ol class="journey">${steps.map((s,i)=>`<li class="${i<=steps.indexOf(o.status)?'filled':''}" ${s===o.status?'aria-current="step"':''}><span>${i<steps.indexOf(o.status)?icon('tick',16):i+1}</span>${i===0?'Получен':s}</li>`).join('')}</ol>`}`
 $('.order-layout').hidden=false
 $('#summary').innerHTML=`${q?`<section class="paper stack estimate"><div class="spread"><h2>Смета</h2><strong>${quoteState[q.state]}</strong></div>
 ${breakdown(q,o.paid)}
 ${pending?`<button class="btn full" id="approve">Согласовать · ${money(q.total)}</button><button class="link" id="change-quote">Запросить изменения</button><small>Подтверждение фиксирует сумму и дату. Оплату согласуйте с Анной отдельно.</small>`:''}</section>`:''}
 <section class="paper stack"><h2>Состав заказа</h2>
 ${o.items.map(i=>`<div class="order-line"><b>${h(i.name)}</b><p>${i.qty} × ${i.unit==='кг'?i.weight+' кг':h(i.unit)} ${h(i.filling)}</p>${i.inscription?`<small>«${h(i.inscription)}» · ${h(i.ink)}</small>`:''}</div>`).join('')||`<p>Индивидуальный заказ ${o.example?'по примеру «'+h(o.example)+'»':''}</p>`}
 ${pending?`<p>Уже внесено · ${money(o.paid)}</p>`:`<div class="breakdown"><div class="spread"><b>${o.status==='Новый'?'Предварительно':'Сумма'}</b><b>${o.total?money(o.total):'Уточняется'}</b></div>
 <div class="spread"><span>Внесено</span><b>${money(o.paid)}</b></div>
 ${o.total&&o.status!=='Отменён'?`<div class="spread"><span>Остаток</span><b>${money(o.total-o.paid)}</b></div>`:''}</div>`}
 ${o.demo?'<small>Демонстрационный заказ. Не отправляйте деньги и личные данные.</small>':''}</section>`
 const thread=$('#thread')
 thread.innerHTML=timeline(o.events)
 thread.scrollTop=thread.scrollHeight
 chat.hidden=closed
 if(pending){
  $('#approve').onclick=()=>{
    if(confirm('Согласовать сумму '+money(q.total)+' на '+dateText(o.day,true)+'?'))refresh('accept',{seq:q.seq})
  }
  $('#change-quote').onclick=()=>{
    const form=document.createElement('form')
    form.className='stack'
    form.innerHTML='<label>Что нужно изменить?<textarea name="revision" required maxlength="760"></textarea></label><button class="btn outline">Отправить пожелания</button>'
    $('#change-quote').replaceWith(form)
    form.elements.revision.focus()
    form.onsubmit=e=>{e.preventDefault();refresh('revise',{seq:q.seq,text:form.elements.revision.value})}
  }
 }
}
async function refresh(action='view',payload={}){
 if(busy)return
 busy=true
 const controls=Array.from(document.querySelectorAll('button'))
 controls.forEach(el=>el.disabled=true)
 try{
  const o=await api('room',{key,action,...payload})
  $('#failure').textContent=''
  if(action==='message')chat.reset()
  const fingerprint=JSON.stringify(o)
  if(fingerprint!==previous){showRoom(o);previous=fingerprint}
 }catch(e){
  $('#failure').textContent=e.message
  if(e.status===404){$('#status').textContent='';$('.order-layout').hidden=true;previous=''}
  if(e.status===409||action!=='view')toast(e.message)
 }finally{busy=false;controls.forEach(el=>el.disabled=false)}
}
chat.onsubmit=e=>{e.preventDefault();refresh('message',{text:chat.elements.text.value})}
$('#reload').onclick=()=>refresh()
$('#copy').onclick=()=>copyLink(location.href,$('header'))
window.onhashchange=()=>location.reload()
refresh()
setInterval(()=>{if(!document.hidden&&previous)refresh()},20000)
