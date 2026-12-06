import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const SESSION_SECONDS = 8 * 60 * 60;
const SCRYPT_MAXMEM = 64 * 1024 * 1024;

export function createPasswordHash(password: string): string {
  if (password.length < 12 || password.length > 256) throw new Error('Password must contain 12 to 256 characters');
  const salt = randomBytes(16);
  const derived = scryptSync(password, salt, 32, { N: 16_384, r: 8, p: 1, maxmem: SCRYPT_MAXMEM });
  return `scrypt$16384$8$1$${salt.toString('base64url')}$${derived.toString('base64url')}`;
}

export function verifyPassword(password: unknown, encoded: string | undefined): boolean {
  if (typeof password !== 'string' || password.length > 256 || !encoded) return false;
  const parts = encoded.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [n, r, p] = parts.slice(1, 4).map(Number);
  if (n !== 16_384 || r !== 8 || p !== 1) return false;
  try {
    const salt = Buffer.from(parts[4], 'base64url');
    const expected = Buffer.from(parts[5], 'base64url');
    if (salt.length !== 16 || expected.length !== 32) return false;
    const actual = scryptSync(password, salt, expected.length, { N: n, r, p, maxmem: SCRYPT_MAXMEM });
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

function signature(expires: number, secret: string): string {
  return createHmac('sha256', secret).update(String(expires)).digest('base64url');
}

export function createAdminSession(secret: string, now = Date.now()): string {
  const expires = Math.floor(now / 1000) + SESSION_SECONDS;
  return `${expires}.${signature(expires, secret)}`;
}

export function verifyAdminSession(value: string | undefined, secret: string | undefined, now = Date.now()): boolean {
  if (!value || !secret) return false;
  const [expiresText, supplied, extra] = value.split('.');
  if (extra !== undefined || !/^\d{10}$/.test(expiresText) || !supplied) return false;
  const expires = Number(expiresText);
  if (!Number.isSafeInteger(expires) || expires <= Math.floor(now / 1000)) return false;
  const expected = Buffer.from(signature(expires, secret));
  const actual = Buffer.from(supplied);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export function cookieValue(header: string | undefined, name: string): string | undefined {
  for (const pair of (header || '').split(';')) {
    const [key, ...parts] = pair.trim().split('=');
    if (key === name) return parts.join('=');
  }
  return undefined;
}

export function generateInviteCode(): string {
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  const body = [...randomBytes(16)].map(value => alphabet[value & 31]).join('');
  return `CP-${body.match(/.{4}/g)?.join('-')}`;
}

export const ADMIN_APP_JS = String.raw`'use strict';
const $=id=>document.getElementById(id);
const api=async(path,options={})=>{
  const response=await fetch(path,{credentials:'same-origin',headers:{'Content-Type':'application/json',...(options.headers||{})},...options});
  const data=await response.json().catch(()=>({}));
  if(!response.ok){const error=new Error(data?.error?.message||'请求失败');error.status=response.status;throw error;}return data;
};
let toastTimer=0;
const toast=(text,error=false)=>{const node=$('message');node.textContent=text||'';node.className=error?'toast error':'toast';node.hidden=!text;clearTimeout(toastTimer);if(text)toastTimer=setTimeout(()=>{node.hidden=true;},error?7000:4000);};
const formatCount=value=>new Intl.NumberFormat('zh-CN').format(value);
const formatFull=value=>value?new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(value)):'—';
const formatShort=value=>value?new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',month:'2-digit',day:'2-digit'}).format(new Date(value)):'—';
const roleLabels={developer:'开发者',designer:'设计师',product_manager:'产品经理',operations:'运营',marketing:'市场/营销',data:'数据/分析',engineer:'工程师',researcher:'科研/学术',teacher:'教师/教育',writer:'写作者/内容创作者',student:'学生',office:'行政/文员',finance:'财务/金融',sales:'销售',hr:'人力资源',customer_support:'客服',legal:'法务',medical:'医疗/健康',freelancer:'自由职业',other:'其他'};
const roleLabel=role=>roleLabels[role]||'其他';
const compact=new Intl.NumberFormat('zh-CN',{notation:'compact',maximumFractionDigits:1});
const formatCompact=value=>value?compact.format(value):'0';
const formatDay=value=>{if(!value)return '—';const parts=String(value).split('-');return parts.length===3?parts[1]+'-'+parts[2]:String(value);};
const todayShanghai=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const formatMonthDay=value=>{if(!value)return '—';const parts=String(value).split('-');return parts.length===3?Number(parts[1])+'月'+Number(parts[2])+'日':String(value);};

/* ---------------- chart tooltip ---------------- */
let hud=null;
const hudTooltip=()=>{if(hud)return hud;hud=document.createElement('div');hud.className='hud-tooltip';hud.setAttribute('role','tooltip');hud.hidden=true;document.body.append(hud);return hud;};
const pointLabel=(day,keyboard,mouse,missing)=>{
  const head='<span class="hud-day">'+formatMonthDay(day)+'</span>';
  if(missing)return head+'<span class="hud-empty">没有上传记录</span>';
  const total=keyboard+mouse;
  const share=total?Math.round(keyboard/total*100):0;
  return head
    +'<span class="hud-total">共 '+formatCount(total)+' 次</span>'
    +'<span class="hud-row"><i class="dot key"></i><span>键盘</span><b>'+formatCount(keyboard)+'</b><em>'+share+'%</em></span>'
    +'<span class="hud-row"><i class="dot mouse"></i><span>鼠标</span><b>'+formatCount(mouse)+'</b><em>'+(100-share)+'%</em></span>'
    +'<span class="hud-bar"><i style="width:'+share+'%"></i></span>';
};
const positionTooltip=(node,el,event)=>{const rect=el.getBoundingClientRect();let x=event?event.clientX:rect.left+rect.width/2;let y=event?event.clientY:rect.top;node.style.left='0';node.style.top='0';const nw=node.offsetWidth,nh=node.offsetHeight,gap=14;x=Math.min(Math.max(x+gap,8),window.innerWidth-nw-8);y=Math.max(8,Math.min(y-nh-gap,window.innerHeight-nh-8));node.style.transform='translate('+Math.round(x)+'px,'+Math.round(y)+'px)';};
const bindChartTooltip=container=>{
  const node=hudTooltip();let active=null;
  const show=(el,event)=>{if(!el||!el.dataset.pointDay)return;active=el;el.classList.add('hover');node.innerHTML=pointLabel(el.dataset.pointDay,Number(el.dataset.pointKeyboard),Number(el.dataset.pointMouse),el.dataset.pointMissing==='1');node.hidden=false;positionTooltip(node,el,event);};
  const hide=()=>{if(active)active.classList.remove('hover');active=null;node.hidden=true;};
  container.addEventListener('pointerover',event=>{const el=event.target.closest('[data-point-day]');if(el)show(el,event);});
  container.addEventListener('pointermove',event=>{const el=event.target.closest('[data-point-day]');if(!el)return;if(el!==active)show(el,event);positionTooltip(node,el,event);});
  container.addEventListener('pointerout',event=>{const el=event.target.closest('[data-point-day]');if(!el||el===active)hide();});
  container.addEventListener('focusin',event=>{const el=event.target.closest('[data-point-day]');if(el)show(el);});
  container.addEventListener('focusout',event=>{const el=event.target.closest('[data-point-day]');if(el)hide();});
};
const markPoint=(el,day,keyboard,mouse,missing)=>{el.dataset.pointDay=day;el.dataset.pointKeyboard=String(keyboard);el.dataset.pointMouse=String(mouse);if(missing)el.dataset.pointMissing='1';el.tabIndex=0;el.setAttribute('role','img');el.setAttribute('aria-label',formatMonthDay(day)+(missing?' 没有上传记录':' 键 '+formatCount(keyboard)+' 鼠 '+formatCount(mouse)));};

/* ---------------- date range filter ---------------- */
const createRangeFilter=(onChange,initialDays)=>{
  const wrap=document.createElement('div');wrap.className='range-filter';
  const selectWrap=document.createElement('span');selectWrap.className='select-wrap';
  const select=document.createElement('select');select.setAttribute('aria-label','日期范围');
  for(const [value,label] of [['7','近 7 天'],['14','近 14 天'],['30','近 30 天'],['90','近 90 天'],['custom','自定义范围']]){const option=document.createElement('option');option.value=value;option.textContent=label;select.append(option);}
  selectWrap.append(select);wrap.append(selectWrap);
  const edit=document.createElement('button');edit.type='button';edit.className='btn range-edit';edit.hidden=true;
  const dialog=document.createElement('dialog');dialog.className='range-calendar';dialog.setAttribute('aria-label','自定义日期范围');
  dialog.innerHTML='<h3>自定义日期范围</h3><div class="range-ends"><button type="button" data-end="start">开始日期<strong></strong></button><button type="button" data-end="end">结束日期<strong></strong></button></div><div class="month-nav"><button type="button" class="btn" aria-label="上个月">‹</button><input type="month" aria-label="显示月份"><button type="button" class="btn" aria-label="下个月">›</button></div><div class="weekdays" aria-hidden="true">'+Array.from('一二三四五六日',day=>'<span>'+day+'</span>').join('')+'</div><div class="calendar-days"></div><footer><small>最多 90 天</small><button type="button" class="btn cancel">取消</button><button type="button" class="btn primary apply">应用</button></footer>';
  wrap.append(edit,dialog);
  let preset=String(initialDays),applied=null,draft,endpoint,month;
  const monthInput=dialog.querySelector('input'),grid=dialog.querySelector('.calendar-days');
  const [prev,next]=dialog.querySelectorAll('.month-nav button');
  const shiftDay=(iso,offset)=>new Date(Date.parse(iso+'T00:00:00Z')+offset*86400000).toISOString().slice(0,10);
  function draw(){
    const today=todayShanghai(),first=new Date(month+'-01T00:00:00Z');
    monthInput.value=month;monthInput.max=today.slice(0,7);next.disabled=month>=monthInput.max;
    for(const button of dialog.querySelectorAll('[data-end]')){
      const key=button.dataset.end;button.setAttribute('aria-pressed',String(key===endpoint));button.querySelector('strong').textContent=draft[key]||'请选择';
    }
    const count=new Date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth()+1,0)).getUTCDate();
    const focusDate=draft[endpoint]||draft.start;
    grid.replaceChildren();
    for(let i=1;i<=count;i++){
      const iso=month+'-'+String(i).padStart(2,'0'),button=document.createElement('button');
      button.type='button';button.textContent=String(i);button.dataset.date=iso;button.tabIndex=iso===focusDate?0:-1;button.setAttribute('aria-label',iso);if(iso===today)button.setAttribute('aria-current','date');
      button.disabled=iso>today||(endpoint==='end'&&(iso<draft.start||iso>shiftDay(draft.start,89)));
      if(i===1)button.style.gridColumnStart=String((first.getUTCDay()+6)%7+1);
      if(iso===draft.start||iso===draft.end)button.className='selected';else if(iso>draft.start&&iso<draft.end)button.className='in-range';
      grid.append(button);
    }
    if(!grid.querySelector('[tabindex="0"]')){const firstEnabled=grid.querySelector('button:not(:disabled)');if(firstEnabled)firstEnabled.tabIndex=0;}
    const span=draft.start&&draft.end?Math.round((Date.parse(draft.end)-Date.parse(draft.start))/86400000)+1:0;
    dialog.querySelector('footer small').textContent=span?'已选 '+span+' 天 · 最多 90 天':'最多 90 天';
    dialog.querySelector('.apply').disabled=!draft.end;
  }
  function open(){
    const today=todayShanghai();draft=applied?{...applied}:{start:shiftDay(today,1-Number(preset)),end:today};
    endpoint='start';month=draft.start.slice(0,7);draw();dialog.showModal();grid.querySelector('[tabindex="0"]')?.focus();
  }
  function moveMonth(offset){const date=new Date(month+'-01T00:00:00Z');date.setUTCMonth(date.getUTCMonth()+offset);month=date.toISOString().slice(0,7);draw();}
  prev.onclick=()=>moveMonth(-1);next.onclick=()=>moveMonth(1);
  monthInput.onchange=()=>{if(/^\d{4}-\d{2}$/.test(monthInput.value)&&monthInput.validity.valid)month=monthInput.value;draw();};
  for(const button of dialog.querySelectorAll('[data-end]'))button.onclick=()=>{endpoint=button.dataset.end;month=(draft[endpoint]||draft.start).slice(0,7);draw();};
  grid.onclick=event=>{
    const iso=event.target.dataset.date;if(!iso)return;
    if(endpoint==='start'){draft.start=iso;draft.end='';endpoint='end';}else draft.end=iso;
    draw();const next=grid.querySelector('[data-date="'+iso+'"]');next.tabIndex=0;next.focus();
  };
  grid.addEventListener('keydown',event=>{
    const focused=event.target.closest('[data-date]');if(!focused)return;
    const offsets={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7};if(!Object.hasOwn(offsets,event.key))return;
    event.preventDefault();const target=shiftDay(focused.dataset.date,offsets[event.key]);if(target>todayShanghai()||(endpoint==='end'&&(target<draft.start||target>shiftDay(draft.start,89))))return;
    if(target.slice(0,7)!==month)month=target.slice(0,7);draw();const next=grid.querySelector('[data-date="'+target+'"]');next.tabIndex=0;next.focus();
  });
  dialog.querySelector('.apply').onclick=()=>{applied={...draft};preset='custom';edit.textContent=(draft.start.slice(0,4)===draft.end.slice(0,4)?draft.start.slice(5):draft.start)+' – '+draft.end.slice(5);edit.title=draft.start+' 至 '+draft.end;edit.hidden=false;dialog.close();onChange();};
  dialog.querySelector('.cancel').onclick=()=>dialog.close();
  dialog.addEventListener('keydown',event=>{if(event.key==='Escape')event.stopPropagation();});
  dialog.addEventListener('close',()=>{select.value=preset;(applied?edit:select).focus();});
  edit.onclick=open;select.value=preset;
  select.onchange=()=>{if(select.value==='custom'){open();return;}preset=select.value;applied=null;edit.hidden=true;onChange();};
  return {el:wrap,query:()=>applied?'start='+applied.start+'&end='+applied.end:'days='+preset,reset:()=>{preset=String(initialDays);applied=null;select.value=preset;edit.hidden=true;}};
};
const loginFailure=error=>error.status===401?'密码不正确，请重新输入。':error.status===429?'尝试次数过多，请稍后再试。':error.status===403?'请从管理台地址重新登录。':'登录失败：'+error.message;
const clearLoginError=()=>{$('login-error').hidden=true;$('login-error').textContent='';$('password').removeAttribute('aria-invalid');};
const showLoginError=text=>{$('login-error').textContent=text;$('login-error').hidden=false;$('password').setAttribute('aria-invalid','true');};
const showLogin=()=>{$('login').hidden=false;$('app-shell').hidden=true;$('view-member').hidden=true;$('revoke-dialog').hidden=true;clearLoginError();$('login-button').disabled=false;$('login-button').textContent='登录';$('login-button').classList.remove('spinning');$('password').focus();};
const showDashboard=()=>{$('login').hidden=true;$('app-shell').hidden=false;};
const handleError=error=>{if(error.status===401)showLogin();else toast(error.message,true);};

const views={overview:['概览','排行榜整体数据与最近同步情况'],members:['成员数据','查看、修复与合并成员的上传数据'],invitations:['邀请码','生成邀请码并跟踪名额占用'],honors:['称号规则','按键盘和鼠标合计次数设置排行榜称号']};
let view='overview';
function updateNavigation(name){
  for(const key of Object.keys(views)){
    const button=$('nav-'+key);
    if(key===name)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current');
  }
}
function showView(name){
  view=name;
  document.body.dataset.view=name;
  $('view-member').hidden=true;
  for(const key of Object.keys(views))$('view-'+key).hidden=key!==name;
  updateNavigation(name);
  $('page-title').textContent=views[name][0];$('page-sub').textContent=views[name][1];
  const refresh=$('refresh');refresh.textContent='刷新中…';refresh.classList.add('spinning');refresh.disabled=true;refresh.setAttribute('aria-busy','true');
  const started=performance.now();
  const done=()=>{const wait=Math.max(0,320-(performance.now()-started));setTimeout(()=>{refresh.textContent='刷新';refresh.classList.remove('spinning');refresh.disabled=false;refresh.removeAttribute('aria-busy');},wait);};
  const task=name==='overview'?loadOverview():name==='members'?loadMembers():name==='invitations'?loadInvitations():loadHonors();
  task.then(done,done);
}

/* ---------------- leaderboard honor rules ---------------- */
const honorDrafts=new Map();
const honorForbidden=/[\u0000-\u001f\u007f\u200b-\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069\ufeff]/u;
const honorPeriod=()=>$('honor-period').value;
const honorPeriodLabel=period=>period==='week'?'周榜':'日榜';
const honorMax=period=>period==='week'?70000000:10000000;
const currentHonorDraft=()=>honorDrafts.get(honorPeriod());
const honorDirty=()=>[...honorDrafts.values()].some(draft=>draft.dirty);
let honorRequest=0,honorSaving=false;
function honorStatus(text,error=false){
  const node=$('honor-status');node.textContent=text;node.classList.toggle('honor-error',error);
}
function updateHonorEditor(){
  const draft=currentHonorDraft(),table=$('honor-rows'),rows=draft?.rows||[],max=honorMax(honorPeriod());
  for(const option of $('honor-period').options){
    option.textContent=honorPeriodLabel(option.value)+(honorDrafts.get(option.value)?.dirty?'（未保存）':'');
  }
  $('honor-editor').hidden=!draft;
  $('honor-period').disabled=honorSaving;
  $('honor-add').disabled=honorSaving||rows.length>=32||Number(rows.at(-1)?.min)>=max;
  $('honor-reset').disabled=honorSaving||!draft;
  $('honor-save').disabled=honorSaving||!draft?.dirty;
  $('honor-discard').hidden=!draft?.dirty;
  $('honor-save').textContent=honorSaving?'保存中…':'保存规则';
  Array.from(table.rows).forEach((tr,index)=>{
    const min=rows[index]?.min,next=rows[index+1]?.min;
    const valid=min!==''&&Number.isInteger(Number(min))&&Number(min)<=max&&
      (index===0?Number(min)===0:Number(min)>Number(rows[index-1].min));
    const titleOk=!!rows[index]?.title.trim()&&!honorForbidden.test(rows[index].title);
    tr.cells[1].textContent=!valid?'—':next===undefined?formatCount(Number(min))+' 及以上':
      next!==''&&Number(next)>Number(min)&&Number(next)<=max?formatCount(Number(min))+'–'+formatCount(Number(next)-1):'—';
    tr.cells[0].firstChild.setAttribute('aria-invalid',String(!valid));
    tr.cells[2].firstChild.setAttribute('aria-invalid',String(!titleOk));
  });
}
function renderHonors(){
  const body=$('honor-rows'),draft=currentHonorDraft(),period=honorPeriod();body.replaceChildren();
  draft?.rows.forEach((tier,index)=>{
    const row=body.insertRow(),min=document.createElement('input'),title=document.createElement('input'),remove=document.createElement('button');
    min.className=title.className='input';min.type='number';min.min='0';min.max=String(honorMax(period));min.step='1';min.required=true;min.value=tier.min;min.readOnly=index===0;
    title.type='text';title.maxLength=40;title.required=true;title.value=tier.title;
    min.setAttribute('aria-label','第 '+(index+1)+' 档的起始次数');title.setAttribute('aria-label','第 '+(index+1)+' 档的称号');
    min.setAttribute('aria-describedby','honor-status');title.setAttribute('aria-describedby','honor-status');
    if(index===0)min.title='第一档固定从 0 开始，不能修改';
    const edit=(field,value)=>{tier[field]=value;draft.dirty=true;honorStatus(honorPeriodLabel(period)+'有未保存的修改。');updateHonorEditor();};
    min.oninput=()=>edit('min',min.value);title.oninput=()=>edit('title',title.value);
    row.insertCell().append(min);row.insertCell();row.insertCell().append(title);
    remove.type='button';remove.className='btn sm';remove.textContent='移除';remove.setAttribute('aria-label','移除第 '+(index+1)+' 档');remove.disabled=index===0;
    remove.onclick=()=>{draft.rows.splice(index,1);draft.dirty=true;renderHonors();body.rows[Math.min(index,body.rows.length-1)].cells[2].firstChild.focus();};
    row.insertCell().append(remove);
  });
  updateHonorEditor();
  if(draft?.dirty)honorStatus(honorPeriodLabel(period)+'有未保存的修改。');else honorStatus('');
}
async function loadHonors(){
  const period=honorPeriod(),request=++honorRequest;
  if(honorSaving)return;
  if(honorDrafts.get(period)?.dirty){renderHonors();return;}
  $('honor-editor').hidden=true;honorStatus('正在读取规则…');
  try{
    const {tiers,revision,defaults}=await api('/admin/api/honors/'+period);
    if(request!==honorRequest)return;
    honorDrafts.set(period,{rows:tiers,revision,defaults,dirty:false});renderHonors();
  }catch(error){if(request===honorRequest){honorStatus('读取失败，请点击「刷新」重试。',true);handleError(error);}}
}
$('honor-period').addEventListener('change',loadHonors);
$('honor-discard').addEventListener('click',()=>{honorDrafts.delete(honorPeriod());loadHonors();});
$('honor-reset').addEventListener('click',()=>{
  const draft=currentHonorDraft();if(!draft)return;
  draft.rows=draft.defaults.map(tier=>({...tier}));draft.dirty=true;renderHonors();
  honorStatus('已载入内置'+(honorPeriod()==='week'?'周榜':'日榜')+'称号，点「保存规则」后生效。');
});
$('honor-add').addEventListener('click',()=>{
  const draft=currentHonorDraft(),last=draft.rows.at(-1),max=honorMax(honorPeriod());
  const proposed=Math.min(max,Number(last.min)+1000);
  draft.rows.push({min:proposed>Number(last.min)?proposed:'',title:''});draft.dirty=true;renderHonors();
  $('honor-rows').rows[draft.rows.length-1].cells[2].firstChild.focus();
});
$('honor-form').addEventListener('submit',async event=>{
  event.preventDefault();
  const draft=currentHonorDraft(),period=honorPeriod(),max=honorMax(period);if(!draft?.dirty||honorSaving)return;
  const tiers=draft.rows.map(row=>({min:Number(row.min),title:row.title.trim()}));
  for(const [index,tier] of tiers.entries()){
    const fields=$('honor-rows').rows[index].querySelectorAll('input'),raw=String(draft.rows[index].min).trim();
    if(!raw||!Number.isInteger(Number(raw))||Number(raw)<0||Number(raw)>max){honorStatus('第 '+(index+1)+' 档的起始次数需要是 0–'+formatCount(max)+' 之间的整数。',true);fields[0].focus();return;}
    if(!tier.title){honorStatus('请填写第 '+(index+1)+' 档的称号。',true);fields[1].focus();return;}
    if(honorForbidden.test(tier.title)){honorStatus('第 '+(index+1)+' 档的称号包含不可见字符，请重新输入。',true);fields[1].focus();return;}
    if(index>0&&tier.min<=tiers[index-1].min){honorStatus('第 '+(index+1)+' 档的起点必须大于上一档。',true);fields[0].focus();return;}
  }
  honorSaving=true;$('honor-fields').disabled=true;updateHonorEditor();honorStatus('正在保存规则…');
  try{
    const saved=await api('/admin/api/honors/'+period,{method:'PUT',body:JSON.stringify({tiers,revision:draft.revision})});
    honorDrafts.set(period,{rows:saved.tiers,revision:saved.revision,defaults:draft.defaults,dirty:false});renderHonors();
    honorStatus('已保存'+honorPeriodLabel(period)+'规则。桌面端刷新排行榜后生效。');
  }catch(error){honorStatus(error.message,true);if(error.status===401)showLogin();}
  finally{honorSaving=false;$('honor-fields').disabled=false;updateHonorEditor();}
});
let logoutArmed=false;
window.addEventListener('beforeunload',event=>{
  if(honorDirty()){event.preventDefault();event.returnValue='';}
});

/* ---------------- overview ---------------- */
function statCard(label,value,hint,onClick){const card=document.createElement(onClick?'button':'div');if(onClick){card.type='button';card.onclick=onClick;}card.className='kpi';const name=document.createElement('span');name.textContent=label;const number=document.createElement('strong');number.textContent=value;card.append(name,number);if(hint){const small=document.createElement('small');small.textContent=hint;card.append(small);}return card;}
let overviewRequest=0;
async function loadOverview(){
  const request=++overviewRequest;
  try{
    const data=await api('/admin/api/overview?'+overviewFilter.query());
    if(request!==overviewRequest)return;
    const cards=$('overview-kpis');cards.replaceChildren(
      statCard('成员总数',formatCount(data.members),'今日活跃 '+formatCount(data.active_today)+' 位'),
      statCard('今日交互次数',formatCount(data.today_keyboard+data.today_mouse),'键 '+formatCount(data.today_keyboard)+' · 鼠 '+formatCount(data.today_mouse)),
      statCard('本周交互次数',formatCount(data.week_keyboard+data.week_mouse),'键 '+formatCount(data.week_keyboard)+' · 鼠 '+formatCount(data.week_mouse)),
      statCard('累计交互次数',formatCount(data.all_keyboard+data.all_mouse),'键 '+formatCount(data.all_keyboard)+' · 鼠 '+formatCount(data.all_mouse)),
      statCard('可用邀请码',formatCount(data.invitations.active)+' 张','剩余 '+formatCount(data.invitations.remaining_slots)+' 个名额',()=>{$('nav-invitations').click();const title=$('page-title');title.tabIndex=-1;title.focus();})
    );
    chartDays=data.days;renderChart(chartDays);
    renderSync(data.sync_days);
    const recent=await api('/admin/api/members?limit=10');
    if(request!==overviewRequest)return;
    const body=$('recent-members');body.replaceChildren();
    for(const member of recent.members){
      const row=document.createElement('tr');
      const name=document.createElement('td');const strong=document.createElement('button');strong.type='button';strong.className='row-link';strong.textContent=member.nickname;strong.title='查看成员详情';strong.addEventListener('click',()=>openMember(member.id,strong));name.append(strong);
      const today=document.createElement('td');today.dataset.label='今日';today.className='num';today.textContent=formatCount(member.today_keyboard+member.today_mouse);
      const seen=document.createElement('td');seen.dataset.label='最后同步';seen.textContent=member.last_seen_at?formatShort(member.last_seen_at)+' '+new Intl.DateTimeFormat('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(member.last_seen_at)):'未同步';
      row.append(name,today,seen);body.append(row);
    }
    $('recent-empty').hidden=recent.members.length!==0;
  }catch(error){handleError(error);}
}
let chartDays=[],chartType='bars';
function renderChart(days){
  const box=$('chart');box.replaceChildren();
  const plot=document.createElement('div');plot.className='chart-plot';plot.style.setProperty('--cols',String(Math.max(days.length,1)));box.append(plot);
  const peak=Math.max(0,...days.map(day=>day.keyboard+day.mouse));
  const lines=chartType==='lines';
  const seriesPeak=Math.max(0,...days.map(day=>Math.max(day.keyboard,day.mouse)));
  const scale=Math.max(1,seriesPeak);
  $('chart-note').textContent=days.length+' 天 · '+(lines?'单日单项峰值 '+formatCount(seriesPeak):'单日合计峰值 '+formatCount(peak))+' 次 · '+(lines?'两条曲线分别为键盘与鼠标':'柱体按键盘与鼠标占比分段');
  if(lines&&days.length){
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.classList.add('chart-lines');svg.setAttribute('viewBox','0 0 100 100');svg.setAttribute('preserveAspectRatio','none');svg.setAttribute('aria-hidden','true');
    for(const [metric,color] of [['keyboard','key'],['mouse','mouse']]){
      const line=document.createElementNS(svg.namespaceURI,'polyline');
      const points=days.map((day,i)=>((i+.5)/days.length*100)+','+(100-day[metric]/scale*100));
      line.setAttribute('points',points.join(' '));line.style.stroke='var(--'+color+')';svg.append(line);
    }
    plot.append(svg);
  }
  const latest=days.length?days[days.length-1].day:'';
  for(const [index,day] of days.entries()){
    const col=document.createElement('div');col.className='col'+(day.day===latest?' today':'');
    const bar=document.createElement('div');bar.className='bar';
    const total=day.keyboard+day.mouse;
    bar.style.height=(total/Math.max(1,peak)*100)+'%';
    const mouse=document.createElement('i');mouse.className='seg mouse';mouse.style.height=(total?day.mouse/total*100:0)+'%';
    const key=document.createElement('i');key.className='seg key';key.style.height=(total?day.keyboard/total*100:100)+'%';
    bar.append(mouse,key);
    const value=document.createElement('span');value.className='chart-value';value.textContent=formatCompact(total);
    const label=document.createElement('span');label.className='lab';label.textContent=formatDay(day.day);
    markPoint(col,day.day,day.keyboard,day.mouse);
    if(lines){
      for(const [metric,color] of [['keyboard','key'],['mouse','mouse']]){
        const dot=document.createElement('i');dot.className='line-dot';dot.style.background='var(--'+color+')';dot.style.bottom=(day[metric]/scale*100)+'%';col.append(dot);
      }
    }else col.append(bar);
    if(days.length<=7||index===0||index===days.length-1||index===Math.floor(days.length/2)){col.append(label);if(!lines&&days.length<=7)col.append(value);}
    plot.append(col);
  }
}
let syncDay=null;
// An upload always writes a row, so a missing row means the member stored nothing for that day.
// "members" counts only members that already existed on that day.
const syncStatus=item=>!item.members?['none','—']:!item.recorded?['missing','0/'+item.members]:item.recorded<item.members?['partial',item.recorded+'/'+item.members]:['full',item.recorded+'/'+item.members];
function renderSync(days){
  const strip=$('sync-strip');strip.replaceChildren();
  const last=days[days.length-1];
  let complete=0;
  for(const item of days){
    const status=syncStatus(item);
    const state=status[0];
    if(state==='full')complete+=1;
    const cell=document.createElement('button');cell.type='button';cell.className='sync-day';cell.dataset.day=item.day;cell.dataset.state=state;
    const isToday=last&&item.day===last.day;
    const dateLabel=formatMonthDay(item.day);
    if(isToday){cell.dataset.today='1';cell.title=dateLabel;}
    const selected=syncDay===item.day;
    cell.setAttribute('aria-expanded',String(selected));cell.setAttribute('aria-controls','sync-missing');
    const label=document.createElement('b');label.textContent=isToday?'今天':item.day.slice(5);
    const value=document.createElement('span');value.textContent=status[1];
    cell.append(label,value);
    const accessibleDate=isToday?'今天，'+dateLabel:dateLabel;
    cell.setAttribute('aria-label',accessibleDate+'已同步 '+item.recorded+' 位，应上传 '+item.members+' 位，查看缺少记录的成员');
    if(!item.members){cell.disabled=true;cell.setAttribute('aria-label',accessibleDate+'还没有成员');}
    cell.addEventListener('click',()=>toggleSyncDay(item.day));
    strip.append(cell);
  }
  const total=days.reduce((sum,item)=>sum+item.keyboard+item.mouse,0);
  const avg=days.length?Math.round(total/days.length):0;
  const line=$('sync-facts');line.replaceChildren();
  const addStrong=(text,value)=>{const b=document.createElement('b');b.textContent=value;line.append(document.createTextNode(text),b);};
  addStrong('近 7 天 ',days.length&&complete===days.length?'每天全员同步':complete+'/'+days.length+' 天全员同步');
  line.append(document.createTextNode(' · 日均交互 '));
  const avgNode=document.createElement('b');avgNode.textContent=formatCount(avg);line.append(avgNode);
  const lastTotal=last?last.keyboard+last.mouse:0;
  if(avg){const diff=Math.round((lastTotal-avg)/avg*100);line.append(document.createTextNode(' · 今日较日均 '+(diff>=0?'高 ':'低 ')+Math.abs(diff)+'%'));}
  if(days.length&&complete<days.length&&days.some(item=>item.members))line.append(document.createTextNode(' · 点日期查看缺记录的成员'));
  if(syncDay&&!days.some(item=>item.day===syncDay))closeSyncDay();
  else if(syncDay)loadSyncDay(syncDay);
}
function toggleSyncDay(day){
  if(syncDay===day){closeSyncDay();return;}
  syncDay=day;
  $('sync-missing').inert=false;
  for(const cell of $('sync-strip').children)cell.setAttribute('aria-expanded',String(cell.dataset.day===day));
  loadSyncDay(day);
}
async function loadSyncDay(day){
  $('sync-missing-title').textContent=formatMonthDay(day)+'缺少记录的成员';
  $('sync-missing-note').textContent='加载中…';
  $('sync-missing-list').replaceChildren();
  $('sync-missing-empty').hidden=true;
  const request=day;
  try{
    const data=await api('/admin/api/overview/sync/'+day);
    if(syncDay!==request)return;
    renderSyncMissing(data);
  }catch(error){
    if(syncDay!==request)return;
    $('sync-missing-note').textContent='加载失败：'+error.message;
  }
}
function renderSyncMissing(data){
  const total=data.missing_total??data.missing.length;
  $('sync-missing-note').textContent='应上传 '+data.members+' 位，已同步 '+data.recorded+' 位，缺少 '+total+' 位。'+(total>data.missing.length?'（仅列出前 '+data.missing.length+' 位）':'')+'成员在当天之后加入的不计入。';
  const list=$('sync-missing-list');list.replaceChildren();
  const empty=$('sync-missing-empty');
  if(!data.missing.length){empty.textContent=data.members?'当天所有成员都有记录。':'当天还没有成员。';empty.hidden=false;return;}
  empty.hidden=true;
  for(const member of data.missing){
    const row=document.createElement('tr');
    const name=document.createElement('td');
    const open=document.createElement('button');open.type='button';open.className='row-link';open.textContent=member.nickname||'未命名成员';
    open.title='查看成员详情';
    open.addEventListener('click',()=>openMember(member.id,open));
    const id=document.createElement('span');id.className='row-sub mono';id.textContent='…'+member.id.slice(-6);
    name.append(open,id);
    const count=document.createElement('td');count.className='num';count.dataset.label='记录天数';count.textContent=member.stats_days?formatCount(member.stats_days)+' 天':'从未';
    const lastDay=document.createElement('td');lastDay.className='mono';lastDay.dataset.label='最后一次记录';lastDay.textContent=member.last_day?formatMonthDay(member.last_day):'—';
    const seen=document.createElement('td');seen.dataset.label='最后同步';seen.textContent=member.last_seen_at?formatFull(member.last_seen_at):'—';
    row.append(name,count,lastDay,seen);
    list.append(row);
  }
}
function closeSyncDay(){
  syncDay=null;
  $('sync-missing').inert=true;
  for(const cell of $('sync-strip').children)cell.setAttribute('aria-expanded','false');
}

/* ---------------- invitations ---------------- */
let invitations=[];
const invitationStatus=item=>item.revoked_at?['已停用','revoked']:item.expired?['已过期','expired']:item.remaining===0?['已满','full']:['可使用','active'];
function renderSummary(rows){
  const active=rows.filter(item=>invitationStatus(item)[1]==='active');
  $('summary-active').textContent=String(active.length);
  $('summary-members').textContent=String(rows.reduce((sum,item)=>sum+item.uses,0));
  $('summary-slots').textContent=String(active.reduce((sum,item)=>sum+item.remaining,0));
}
function renderInvitations(){
  renderSummary(invitations);
  const body=$('invitation-list');body.replaceChildren();
  $('empty').hidden=invitations.length!==0;
  for(const item of invitations){
    const [status,statusClass]=invitationStatus(item),row=document.createElement('tr');
    const created=document.createElement('td');created.dataset.label='创建';created.textContent=formatFull(item.created_at);
    const occupancy=document.createElement('td');occupancy.dataset.label='加入 / 容量';
    const count=document.createElement('strong');count.className='strong-num';count.textContent=String(item.uses);
    const capacity=document.createElement('span');capacity.className='muted';capacity.textContent=' / '+item.max_uses;occupancy.append(count,capacity);
    const remaining=document.createElement('td');remaining.dataset.label='剩余';remaining.className='num';remaining.textContent=String(item.remaining);
    const expires=document.createElement('td');expires.dataset.label='有效至';expires.textContent=item.expires_at===null?'永久有效':formatFull(item.expires_at);
    const state=document.createElement('td');state.dataset.label='状态';const chip=document.createElement('span');chip.className='pill '+statusClass;chip.textContent=status;state.append(chip);
    const action=document.createElement('td');action.className='row-action';
    if(statusClass==='active'){const button=document.createElement('button');button.type='button';button.className='btn sm danger';button.textContent='停用';button.addEventListener('click',()=>openRevoke(item.id,button));action.append(button);}
    row.append(created,occupancy,remaining,expires,state,action);body.append(row);
  }
}
function renderCodeRows(list,codes){list.replaceChildren();for(const value of codes){const row=document.createElement('div'),code=document.createElement('code'),copy=document.createElement('button');row.className='code-row';code.textContent=value;copy.type='button';copy.className='btn sm';copy.textContent='复制';copy.addEventListener('click',async()=>{await navigator.clipboard.writeText(value);copy.textContent='已复制';setTimeout(()=>{copy.textContent='复制';},1200);});row.append(code,copy);list.append(row);}}
function showCodes(codes){
  renderCodeRows($('code-list'),codes);
  $('generated').hidden=false;$('copy-all').onclick=async()=>{await navigator.clipboard.writeText(codes.join('\n'));toast('已复制全部邀请码');};
}
async function loadInvitations(){
  try{const data=await api('/admin/api/invitations');invitations=data.invitations;renderInvitations();}
  catch(error){handleError(error);}
}
let revokeId=null,revokeFocus=null;
function openRevoke(id,trigger){revokeId=id;revokeFocus=trigger;$('revoke-dialog').hidden=false;$('app-shell').inert=true;$('revoke-cancel').focus();}
function closeRevoke(){revokeId=null;$('revoke-dialog').hidden=true;$('app-shell').inert=false;if(revokeFocus)revokeFocus.focus();}
async function revoke(){if(!revokeId)return;const id=revokeId,button=$('revoke-confirm');button.disabled=true;try{await api('/admin/api/invitations/'+encodeURIComponent(id),{method:'DELETE'});closeRevoke();toast('邀请码已停用');await loadInvitations();}catch(error){toast(error.message,true);}finally{button.disabled=false;}}

/* ---------------- members ---------------- */
let memberPage=1,memberPageSize=20,memberQuery='';
let memberData={members:[],total:0,pages:1,page:1,page_size:20};
let mergeCandidates=[],detailData=null,detailTrigger=null,mergeSource=null,mergeSourceName='';
function numCell(label,keyboard,mouse,strong=true){
  const cell=document.createElement('td');cell.dataset.label=label;cell.className='num';
  const total=document.createElement('span');total.className=strong?'strong-num':'soft-num';total.textContent=formatCount(keyboard+mouse);
  total.title='键 '+formatCount(keyboard)+' · 鼠 '+formatCount(mouse);
  cell.append(total);return cell;
}
async function loadMembers(page){
  if(typeof page==='number')memberPage=page;
  const params=['page='+memberPage,'limit='+memberPageSize];
  if(memberQuery)params.push('query='+encodeURIComponent(memberQuery));
  try{
    const data=await api('/admin/api/members?'+params.join('&'));
    memberData=data;memberPage=data.page;
    if(memberPage>data.pages&&data.pages>=1){await loadMembers(data.pages);return;}
    renderMembers();renderPager();
  }catch(error){handleError(error);}
}
function renderMembers(){
  const body=$('member-list');body.replaceChildren();
  $('member-empty').hidden=memberData.members.length!==0;
  $('member-empty').textContent=memberQuery?'没有匹配「'+memberQuery+'」的成员。':'还没有成员数据。';
  for(const member of memberData.members){
    const row=document.createElement('tr');
    const name=document.createElement('td');name.dataset.label='成员';
    const cell=document.createElement('div');cell.className='member-cell';
    const strong=document.createElement('span');strong.className='member-name';strong.textContent=member.nickname;
    const id=document.createElement('span');id.className='member-id';id.title=member.id;
    const idFull=document.createElement('span');idFull.className='id-full';idFull.textContent=member.id;
    const idShort=document.createElement('span');idShort.className='id-short';idShort.textContent=member.id.slice(0,8)+'…'+member.id.slice(-12);
    id.append(idFull,idShort);
    cell.append(strong,id);name.append(cell);
    const devices=document.createElement('td');devices.dataset.label='设备';devices.className='num';devices.textContent=String(member.devices);
    const seen=document.createElement('td');seen.dataset.label='最后同步';seen.textContent=member.last_seen_at?formatFull(member.last_seen_at):'未同步';
    const action=document.createElement('td');action.className='row-action';
    const open=document.createElement('button');open.type='button';open.className='btn sm';open.textContent='查看';
    open.addEventListener('click',()=>openMember(member.id,open));
    action.append(open);
    row.append(name,numCell('今日',member.today_keyboard,member.today_mouse),numCell('本周',member.week_keyboard,member.week_mouse,false),numCell('总计',member.total_keyboard,member.total_mouse,false),devices,seen,action);
    body.append(row);
  }
}
function renderPager(){
  const pages=Math.max(1,memberData.pages||1);
  $('pager-summary').textContent='共 '+formatCount(memberData.total||0)+' 位成员';
  $('pager-pages').textContent='第 '+memberPage+' / '+pages+' 页';
  $('page-prev').disabled=memberPage<=1;
  $('page-next').disabled=memberPage>=pages;
}

/* ---------------- member detail ---------------- */
const MEMBER_TABS=['info','days','security','merge'];
const memberHash=()=>{const matched=/^#member\/([^/]+)(?:\/(info|days|security|merge))?$/.exec(location.hash);if(!matched)return null;try{return {id:decodeURIComponent(matched[1]),tab:matched[2]||'info'};}catch{return null;}};
const setHash=(hash,replace)=>{const url=location.pathname+location.search+hash;if(replace)history.replaceState(null,'',url);else history.pushState(null,'',url);};
async function openMember(id,trigger,tab,fromHistory){
  try{
    detailFilter.reset();
    const [detail,candidates]=await Promise.all([api('/admin/api/members/'+encodeURIComponent(id)+'?'+detailFilter.query()),api('/admin/api/members?limit=200')]);
    detailData=detail;detailTrigger=trigger||null;mergeCandidates=candidates.members;
    renderDetail();showTab(tab||'info');
    for(const key of Object.keys(views))$('view-'+key).hidden=true;
    updateNavigation('members');
    $('view-member').hidden=false;
    const current=memberHash();
    if(!fromHistory&&!(current&&current.id===detail.member.id))setHash('#member/'+encodeURIComponent(detail.member.id)+'/'+(tab||'info'),false);
    window.scrollTo({top:0});
    // Only pull focus when the user opened the detail; a deep link should keep the document start.
    if(trigger)$('member-back').focus({preventScroll:true});
  }catch(error){handleError(error);}
}
function closeDetail(fromHistory){
  detailData=null;mergeCandidates=[];
  $('detail-code-list').replaceChildren();$('detail-codes-out').hidden=true;closeMerge();
  if(!fromHistory&&memberHash())setHash('',false);
  showView('members');
  const destination=detailTrigger?.isConnected?detailTrigger:$('member-query');
  destination.focus({preventScroll:true});detailTrigger=null;
}
let editing=false;
function setEditing(on){
  editing=on;const panel=document.querySelector('[data-panel="days"]');
  panel.classList.toggle('editing',on);
  $('days-edit-toggle').textContent=on?'退出编辑':'进入编辑';
  $('days-mode').textContent=on?'编辑中：改动保存后立即影响公开排行榜，无法撤销；数值取 0 到 5000000 的整数。':'只读浏览。需要修复数据时点「进入编辑」。';
  $('days-mode').classList.toggle('warn',on);
  for(const input of panel.querySelectorAll('.day-input')){input.readOnly=!on;input.hidden=!on;}
  for(const text of panel.querySelectorAll('.day-readonly'))text.hidden=on;
  for(const button of panel.querySelectorAll('.save-day'))button.hidden=!on;
}
const shanghaiDayOf=value=>{const date=new Date(value);return Number.isNaN(date.getTime())?'':new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(date);};
const nextDay=day=>{const date=new Date(day+'T00:00:00Z');date.setUTCDate(date.getUTCDate()+1);return date.toISOString().slice(0,10);};
// Day-by-day series for the requested range: uploaded rows plus the days the member kept no
// record. Days before the member joined are not listed at all, so "0" always means "did not upload".
// A first sync backfills the last few days, so real rows can precede created_at; never hide them.
function detailSeries(data){
  const map=new Map((data.days||[]).map(day=>[day.day,day]));
  const joinDay=data.member?shanghaiDayOf(data.member.created_at):'';
  const start=data.start_day||'',end=data.end_day||'';
  if(!start||!end)return {series:(data.days||[]).slice().reverse().map(day=>Object.assign({recorded:true},day)),joinDay,start,end};
  const firstDay=(data.days||[]).reduce((min,day)=>!min||day.day<min?day.day:min,'');
  const joinStart=joinDay&&joinDay>start?joinDay:start;
  const cursorStart=firstDay&&firstDay<joinStart?firstDay:joinStart;
  const series=[];
  for(let cursor=cursorStart,guard=0;cursor<=end&&guard<400;cursor=nextDay(cursor),guard+=1){
    const day=map.get(cursor);
    series.push(day?{day:cursor,keyboard:day.keyboard,mouse:day.mouse,updated_at:day.updated_at,recorded:true}:{day:cursor,keyboard:0,mouse:0,updated_at:null,recorded:false});
  }
  return {series,joinDay,start,end};
}
function renderTrend(data){
  const box=$('detail-trend'),foot=$('detail-trend-foot');
  box.replaceChildren();
  const {series}=detailSeries(data);
  box.style.setProperty('--cols',String(Math.max(series.length,1)));
  const peak=Math.max(1,...series.map(day=>day.keyboard+day.mouse));
  for(const day of series){
    const total=day.keyboard+day.mouse;
    const col=document.createElement('div');col.className='tcol';
    if(!day.recorded)col.dataset.missing='1';
    if(day.recorded)col.style.height=Math.max(total?4:2,Math.round(total/peak*100))+'%';
    markPoint(col,day.day,day.keyboard,day.mouse,!day.recorded);
    if(day.recorded){
      const mouse=document.createElement('i');mouse.className='m';mouse.style.height=(total?day.mouse/total*100:0)+'%';
      const key=document.createElement('i');key.className='k';key.style.height=(total?day.keyboard/total*100:100)+'%';
      col.append(mouse,key);
    }
    box.append(col);
  }
  if(!series.length){const empty=document.createElement('p');empty.className='empty';empty.textContent='这段时间没有每日记录。';box.append(empty);}
  foot.replaceChildren();
  if(series.length){
    const keySum=series.reduce((sum,day)=>sum+day.keyboard,0),mouseSum=series.reduce((sum,day)=>sum+day.mouse,0);
    const recorded=series.filter(day=>day.recorded).length;
    const range=document.createElement('span');range.textContent=formatDay(series[0].day)+' → '+formatDay(series[series.length-1].day)+' · 共 '+series.length+' 天'+(recorded<series.length?'（'+recorded+' 天有记录）':'');
    const sums=document.createElement('span');sums.textContent='键 '+formatCount(keySum)+' · 鼠 '+formatCount(mouseSum);
    foot.append(range,sums);
  }
  const axis=$('detail-trend-axis');axis.replaceChildren();
  if(series.length){
    const picks=[series[0],series[Math.floor((series.length-1)/2)],series[series.length-1]];
    for(const day of picks){const tick=document.createElement('span');tick.textContent=day.day.slice(5);axis.append(tick);}
  }
}
function syncSource(){$('merge-source-id').textContent=$('merge-source').value||'';}
function showTab(name){
  if(MEMBER_TABS.indexOf(name)<0)name='info';
  for(const tab of document.querySelectorAll('[data-tab]')){
    const selected=tab.dataset.tab===name;
    tab.setAttribute('aria-selected',String(selected));
    tab.tabIndex=selected?0:-1;
  }
  for(const panel of document.querySelectorAll('[data-panel]'))panel.hidden=panel.dataset.panel!==name;
  if(name!=='days'&&editing)setEditing(false);
  if(detailData){
    const current=memberHash();
    if(!current||current.id!==detailData.member.id||current.tab!==name)setHash('#member/'+encodeURIComponent(detailData.member.id)+'/'+name,true);
  }
}
function renderDetail(){
  const member=detailData.member,data=detailData;
  closeMerge();
  document.body.dataset.view='member';
  $('detail-name').textContent=member.nickname;
  $('detail-avatar').textContent=(member.nickname||'?').trim().slice(0,1);
  $('detail-role').textContent=roleLabel(member.role);
  const visibility=$('detail-visibility');
  visibility.textContent=member.activity_visible?'资料公开':'资料隐藏';
  visibility.className='pill'+(member.activity_visible?'':' private');
  $('detail-uid').textContent=member.id;
  // The badge matches the "recorded days" card below; the day table itself still shows every calendar day in range.
  $('tab-days-count').textContent=String(detailSeries(data).series.filter(day=>day.recorded).length);
  $('tab-devices-count').textContent=String(data.devices.length);
  const lastSeen=data.devices.map(item=>item.last_seen_at).filter(Boolean).sort().pop()||null;
  const keyTotal=data.total.keyboard,mouseTotal=data.total.mouse,interactions=keyTotal+mouseTotal;
  const stats=$('detail-stats');stats.replaceChildren();
  const keyShare=interactions?Math.round(keyTotal/interactions*100):0;
  const latestDevice=data.devices.slice().sort((a,b)=>String(b.last_seen_at||'').localeCompare(String(a.last_seen_at||'')))[0];
  const statRow=[
    ['累计键盘',formatCount(keyTotal),keyShare+'% 的交互来自键盘'],
    ['累计鼠标',formatCount(mouseTotal),(100-keyShare)+'% 的交互来自鼠标'],
    ['记录天数',formatCount(data.total.stats_days)+' 天',data.total.first_day?data.total.first_day+' 起':'暂无记录'],
    ['已登录设备',String(data.devices.length)+' 台',latestDevice?('最近使用 '+formatDay(String(latestDevice.last_seen_at).slice(0,10))):'暂无设备']
  ];
  for(const [label,value,note] of statRow){const node=document.createElement('div');node.className='stat';const name=document.createElement('span');name.textContent=label;const number=document.createElement('strong');number.textContent=value;const small=document.createElement('span');small.className='stat-note';small.textContent=note;node.append(name,number,small);stats.append(node);}
  const info=$('detail-info');info.replaceChildren();
  const facts=[['成员 ID',member.id,true],['角色',roleLabel(member.role)],['资料可见性',member.activity_visible?'公开（出现在排行榜）':'隐藏（不出现在排行榜）'],['加入时间',formatFull(member.created_at)],['最近同步',lastSeen?formatFull(lastSeen):'从未同步'],['剩余恢复码',(member.recovery_codes||0)+' 个']];
  for(const [label,value,mono] of facts){const row=document.createElement('div'),dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=label;const content=document.createElement('span');content.textContent=value;if(mono)content.className='mono';dd.append(content);row.append(dt,dd);info.append(row);}
  renderTrend(data);
  const devicesQuick=$('detail-devices-quick');devicesQuick.replaceChildren();
  const recentDevices=data.devices.slice().sort((a,b)=>String(b.last_seen_at||'').localeCompare(String(a.last_seen_at||''))).slice(0,3);
  if(!recentDevices.length){const li=document.createElement('li');li.className='empty-line';li.textContent='没有已登录的设备。';devicesQuick.append(li);}
  for(const device of recentDevices){const li=document.createElement('li');const name=document.createElement('span');name.className='dev-name';name.textContent=device.name||'未命名设备';const time=document.createElement('span');time.className='dev-time';time.textContent=device.last_seen_at?formatFull(device.last_seen_at):'未使用';li.append(name,time);devicesQuick.append(li);}
  const daySeries=detailSeries(data).series;
  $('detail-days-count').textContent=String(daySeries.length);
  $('days-foot-count').textContent=String(daySeries.length);
  $('detail-codes-out').hidden=true;
  const days=$('detail-days');days.replaceChildren();
  const peakDay=Math.max(1,...daySeries.map(day=>day.keyboard+day.mouse));
  if(!daySeries.length){const row=document.createElement('tr'),cell=document.createElement('td');cell.colSpan=5;cell.className='empty';cell.textContent='这段时间没有每日记录。';row.append(cell);days.append(row);}
  for(const day of daySeries){
    const row=document.createElement('tr');
    const date=document.createElement('td');date.dataset.label='日期';
    const dateValue=document.createElement('span');dateValue.className='day-date';dateValue.textContent=day.day;
    const dateStamp=document.createElement('span');dateStamp.className='day-stamp';dateStamp.textContent=!day.recorded?'未上传':day.keyboard+day.mouse===0?'零交互上传':formatShort(day.updated_at)+' 更新';date.append(dateValue,dateStamp);
    if(!day.recorded){
      row.className='drow-missing';
      const note=document.createElement('td');note.colSpan=3;note.className='day-missing';note.textContent='没有上传记录';
      const blank=document.createElement('td');blank.className='row-action';
      row.append(date,note,blank);days.append(row);continue;
    }
    const barCell=document.createElement('td');barCell.dataset.label='键/鼠分布';
    const bar=document.createElement('div');bar.className='dbar';bar.title='键 '+formatCount(day.keyboard)+' · 鼠 '+formatCount(day.mouse);
    const keyBar=document.createElement('i');keyBar.className='k';keyBar.style.width=(day.keyboard/peakDay*100).toFixed(2)+'%';
    const mouseBar=document.createElement('i');mouseBar.className='m';mouseBar.style.width=(day.mouse/peakDay*100).toFixed(2)+'%';
    bar.append(keyBar,mouseBar);barCell.append(bar);
    const keyboardCell=document.createElement('td');keyboardCell.dataset.label='键盘';keyboardCell.className='num';    const keyboardWrap=document.createElement('div');keyboardWrap.className='day-cell';
    const keyboardText=document.createElement('span');keyboardText.className='day-readonly';keyboardText.textContent=formatCount(day.keyboard);
    const keyboard=document.createElement('input');keyboard.type='number';keyboard.className='input day-input';keyboard.min='0';keyboard.max='5000000';keyboard.value=String(day.keyboard);keyboard.setAttribute('aria-label',day.day+' 键盘');keyboard.hidden=true;
    keyboardWrap.append(keyboardText,keyboard);keyboardCell.append(keyboardWrap);
    const mouseCell=document.createElement('td');mouseCell.dataset.label='鼠标';mouseCell.className='num';
    const mouseWrap=document.createElement('div');mouseWrap.className='day-cell';
    const mouseText=document.createElement('span');mouseText.className='day-readonly';mouseText.textContent=formatCount(day.mouse);
    const mouse=document.createElement('input');mouse.type='number';mouse.className='input day-input';mouse.min='0';mouse.max='5000000';mouse.value=String(day.mouse);mouse.setAttribute('aria-label',day.day+' 鼠标');mouse.hidden=true;
    mouseWrap.append(mouseText,mouse);mouseCell.append(mouseWrap);
    const action=document.createElement('td');action.className='row-action';
    const save=document.createElement('button');save.type='button';save.className='btn sm save-day';save.textContent='保存';save.hidden=true;
    save.addEventListener('click',()=>saveDay(day,keyboard,mouse,save));
    action.append(save);row.append(date,barCell,keyboardCell,mouseCell,action);days.append(row);
  }
  $('days-total-keyboard').textContent=formatCount(data.days.reduce((sum,day)=>sum+day.keyboard,0));
  $('days-total-mouse').textContent=formatCount(data.days.reduce((sum,day)=>sum+day.mouse,0));
  const devices=$('detail-devices');devices.replaceChildren();
  if(!data.devices.length){const row=document.createElement('tr'),cell=document.createElement('td');cell.colSpan=4;cell.className='empty';cell.textContent='没有已登录的设备。';row.append(cell);devices.append(row);}
  for(const device of data.devices){
    const row=document.createElement('tr');
    const name=document.createElement('td');name.dataset.label='设备';name.textContent=device.name||'未命名设备';
    const created=document.createElement('td');created.dataset.label='首次登录';created.textContent=formatFull(device.created_at);
    const seen=document.createElement('td');seen.dataset.label='最近使用';seen.textContent=formatFull(device.last_seen_at);
    const action=document.createElement('td');action.className='row-action';
    const revokeButton=document.createElement('button');revokeButton.type='button';revokeButton.className='btn sm danger';revokeButton.textContent='下线';
    revokeButton.addEventListener('click',()=>{
      if(revokeButton.dataset.armed!=='1'){revokeButton.dataset.armed='1';revokeButton.textContent='确认下线';setTimeout(()=>{if(revokeButton.dataset.armed==='1'){revokeButton.dataset.armed='';revokeButton.textContent='下线';}},4000);return;}
      revokeButton.dataset.armed='';dropDevice(device.id,revokeButton);
    });
    action.append(revokeButton);row.append(name,created,seen,action);devices.append(row);
  }
  const target=$('merge-source');target.replaceChildren();
  for(const candidate of mergeCandidates){
    if(candidate.id===data.member.id)continue;
    const option=document.createElement('option');option.value=candidate.id;option.textContent=candidate.nickname+' · '+candidate.id;target.append(option);
  }
  $('merge-target-name').textContent=member.nickname;$('merge-target-id').textContent=member.id;
  $('merge-box').hidden=false;$('merge-preview-button').disabled=target.options.length===0;
  if(!target.options.length){const none=document.createElement('option');none.textContent='没有其他成员可合并';none.value='';target.append(none);}
  syncSource();setEditing(false);
}
async function saveDay(day,keyboard,mouse,button){
  const date=day.day;
  const keyboardValue=Number(keyboard.value),mouseValue=Number(mouse.value);
  const valid=value=>Number.isInteger(value)&&value>=0&&value<=5000000;
  if(!valid(keyboardValue)||!valid(mouseValue)){toast(date+' 必须是 0 到 5000000 之间的整数',true);return;}
  if(button.dataset.armed!=='1'){
    button.dataset.armed='1';button.textContent='确认保存';button.classList.add('armed');
    toast(date+'：键 '+formatCount(day.keyboard)+'→'+formatCount(keyboardValue)+'，鼠 '+formatCount(day.mouse)+'→'+formatCount(mouseValue)+'。再点一次「确认保存」写入排行榜。');
    setTimeout(()=>{if(button.dataset.armed==='1'){button.dataset.armed='';button.textContent='保存';button.classList.remove('armed');}},5000);
    return;
  }
  button.dataset.armed='';button.textContent='保存';button.classList.remove('armed');
  button.disabled=true;
  try{
    await api('/admin/api/members/'+encodeURIComponent(detailData.member.id)+'/days/'+date,{method:'PUT',body:JSON.stringify({keyboard:keyboardValue,mouse:mouseValue})});
    toast(detailData.member.nickname+' · '+date+' 已保存，排行榜已更新。');await refreshDetail();await loadMembers();
  }catch(error){toast(error.message,true);}
  finally{button.disabled=false;}
}
async function dropDevice(id,button){
  button.disabled=true;
  try{
    await api('/admin/api/members/'+encodeURIComponent(detailData.member.id)+'/devices/'+encodeURIComponent(id),{method:'DELETE'});
    toast('设备已下线。');await refreshDetail();await loadMembers();
  }catch(error){toast(error.message,true);}
  finally{button.disabled=false;}
}
async function refreshDetail(){
  if(!detailData)return;
  try{detailData=await api('/admin/api/members/'+encodeURIComponent(detailData.member.id)+'?'+detailFilter.query());renderDetail();}
  catch(error){toast(error.message,true);}
}
const recoveryLabel='重新生成恢复码';
async function regenerateCodes(event){
  const button=event.currentTarget,id=detailData.member.id;
  if(button.dataset.armed!=='1'){
    button.dataset.armed='1';button.textContent='确认：旧码将全部失效';
    setTimeout(()=>{if(button.dataset.armed==='1'){button.dataset.armed='';button.textContent=recoveryLabel;}},4000);
    return;
  }
  button.dataset.armed='';button.textContent=recoveryLabel;button.disabled=true;
  try{
    const data=await api('/admin/api/members/'+encodeURIComponent(id)+'/recovery-codes',{method:'POST'});
    await refreshDetail();
    renderCodeRows($('detail-code-list'),data.recovery_codes);$('detail-codes-out').hidden=false;
    toast('恢复码已重新生成，旧码全部失效。');
  }catch(error){toast(error.message,true);}
  finally{button.disabled=false;}
}

/* ---------------- merge ---------------- */
function dayCell(label,keyboard,mouse){const cell=document.createElement('td');cell.className='num';cell.dataset.label=label;const total=document.createElement('span');total.textContent=formatCount(keyboard+mouse);const split=document.createElement('span');split.className='cell-split';split.textContent='键 '+formatCount(keyboard)+' · 鼠 '+formatCount(mouse);cell.append(total,split);return cell;}
function setStep(n){for(let i=1;i<=3;i+=1)$('step-'+i).className=i===n?'on':i<n?'done':'';}
function closeMerge(){$('merge-review').hidden=true;setStep(1);$('merge-preview-wrap').hidden=true;$('merge-note').hidden=true;$('merge-confirm').value='';$('merge-run').disabled=true;$('merge-run').textContent='执行合并并删除对方账号';$('merge-title').textContent='合并账号';syncSource();mergeSource=null;mergeSourceName='';}
async function previewMerge(event){
  const button=event.currentTarget,source=$('merge-source').value;
  if(!source){toast('没有可合并的账号',true);return;}
  button.disabled=true;
  try{
    const data=await api('/admin/api/members/'+encodeURIComponent(detailData.member.id)+'/merge-preview?source_id='+encodeURIComponent(source));
    mergeSource=data.source.id;mergeSourceName=data.source.nickname;
    $('merge-title').textContent='把「'+data.source.nickname+'」并入「'+detailData.member.nickname+'」';setStep(2);
    $('merge-run').textContent='合并并删除「'+data.source.nickname+'」';
    const body=$('merge-preview-body');body.replaceChildren();
    for(const day of data.days){
      const row=document.createElement('tr');
      const date=document.createElement('td');date.dataset.label='日期';date.textContent=day.day;
      if(day.overlap){const flag=document.createElement('span');flag.className='tag';flag.textContent='重叠';date.append(flag);}
      row.append(date,dayCell('来源',day.source_keyboard,day.source_mouse),dayCell('目标',day.target_keyboard,day.target_mouse),dayCell('合并后',day.result_keyboard,day.result_mouse));
      body.append(row);
    }
    $('merge-preview-wrap').hidden=false;$('merge-review').hidden=false;setStep(3);$('merge-confirm').focus();
    const note=$('merge-note');note.hidden=false;
    note.className=data.source_older_days?'hint warn':'hint';
    note.textContent='对方共 '+data.source_totals.days+' 天记录（键盘 '+formatCount(data.source_totals.keyboard)+' · 鼠标 '+formatCount(data.source_totals.mouse)+'）。'+(data.source_older_days?'另有 '+data.source_older_days+' 天超出 31 天窗口，仍会按较大值合并，但这里没有逐日列出。':'以上为全部可合并的日期。');
    $('merge-run').disabled=false;
  }catch(error){toast(error.message,true);}
  finally{button.disabled=false;}
}
async function runMerge(event){
  const button=event.currentTarget,source=$('merge-source').value,typed=$('merge-confirm').value.trim();
  if(!mergeSource||mergeSource!==source){toast('请先预览当前选中账号的合并结果',true);return;}
  if(!typed){toast('请输入对方昵称以确认合并',true);return;}
  button.disabled=true;
  const targetName=detailData.member.nickname,sourceName=mergeSourceName||'对方';
  try{
    const data=await api('/admin/api/members/'+encodeURIComponent(detailData.member.id)+'/merge',{method:'POST',body:JSON.stringify({source_id:source,confirm:typed})});
    toast('已把「'+sourceName+'」并入「'+targetName+'」，合并 '+data.merged_days+' 天记录，被并入的成员已删除。');
    await loadMembers();await refreshDetail();
  }catch(error){toast(error.message,true);button.disabled=false;mergeSource=null;$('merge-preview-wrap').hidden=true;$('merge-note').hidden=true;}
}

/* ---------------- wiring ---------------- */
$('nav-overview').addEventListener('click',()=>{showView('overview');setHash('',true);});
$('nav-members').addEventListener('click',()=>{showView('members');setHash('',true);});
$('nav-invitations').addEventListener('click',()=>{showView('invitations');setHash('',true);});
$('nav-honors').addEventListener('click',()=>{showView('honors');setHash('',true);});
$('refresh').addEventListener('click',()=>{showView(view);setHash('',true);});
$('logout').addEventListener('click',async()=>{
  if(!logoutArmed&&honorDirty()){logoutArmed=true;showView('honors');honorStatus('有未保存的称号规则，再次点击「安全退出」将放弃修改。',true);$('honor-status').scrollIntoView({block:'nearest'});return;}
  try{await api('/admin/api/session',{method:'DELETE'});}finally{logoutArmed=false;honorDrafts.clear();showLogin();}
});
$('login-form').addEventListener('submit',async event=>{
  event.preventDefault();
  const button=$('login-button'),password=$('password');
  clearLoginError();button.disabled=true;button.textContent='登录中…';button.classList.add('spinning');button.setAttribute('aria-busy','true');
  try{
    await api('/admin/api/session',{method:'POST',body:JSON.stringify({password:password.value})});
    password.value='';showDashboard();showView('overview');setHash('',true);
  }catch(error){showLoginError(loginFailure(error));password.focus();password.select();}
  finally{button.disabled=false;button.textContent='登录';button.classList.remove('spinning');button.removeAttribute('aria-busy');}
});
$('password').addEventListener('input',()=>{if(!$('login-error').hidden)clearLoginError();});
$('generate-form').addEventListener('submit',async event=>{event.preventDefault();const button=$('generate-button');button.disabled=true;button.textContent='生成中…';try{const data=await api('/admin/api/invitations',{method:'POST',body:JSON.stringify({max_uses:Number($('max-uses').value),valid_days:$('valid-days').value==='permanent'?'permanent':Number($('valid-days').value),count:Number($('count').value)})});showCodes(data.codes);toast('邀请码已生成。原始邀请码只显示这一次，请立即保存。');await loadInvitations();}catch(error){toast(error.message,true);}finally{button.disabled=false;button.textContent='生成邀请码';}});
$('revoke-cancel').addEventListener('click',closeRevoke);
$('revoke-close').addEventListener('click',closeRevoke);
$('revoke-confirm').addEventListener('click',revoke);
$('revoke-dialog').addEventListener('click',event=>{if(event.target===$('revoke-dialog'))closeRevoke();});
$('revoke-dialog').addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();closeRevoke();}if(event.key==='Tab'){const focusable=[$('revoke-close'),$('revoke-cancel'),$('revoke-confirm')],index=focusable.indexOf(document.activeElement);event.preventDefault();focusable[(index+(event.shiftKey?-1:1)+focusable.length)%focusable.length].focus();}});
$('member-search').addEventListener('submit',event=>{event.preventDefault();memberQuery=$('member-query').value.trim();loadMembers(1);});
$('member-page-size').addEventListener('change',event=>{memberPageSize=Number(event.currentTarget.value);loadMembers(1);});
$('page-prev').addEventListener('click',()=>{if(memberPage>1)loadMembers(memberPage-1);});
$('page-next').addEventListener('click',()=>{if(memberPage<memberData.pages)loadMembers(memberPage+1);});
$('member-back').addEventListener('click',()=>closeDetail());
$('detail-codes').addEventListener('click',regenerateCodes);
$('detail-codes-quick').addEventListener('click',()=>{showTab('security');$('detail-codes').focus();});
$('detail-merge-quick').addEventListener('click',()=>showTab('merge'));
$('detail-devices-more').addEventListener('click',()=>showTab('security'));
$('merge-preview-button').addEventListener('click',previewMerge);
$('merge-run').addEventListener('click',runMerge);
$('merge-cancel').addEventListener('click',closeMerge);
$('merge-source').addEventListener('change',closeMerge);
const detailTabs=[...document.querySelectorAll('[data-tab]')];
for(const [index,tab] of detailTabs.entries()){
  tab.addEventListener('click',()=>showTab(tab.dataset.tab));
  tab.addEventListener('keydown',event=>{
    const last=detailTabs.length-1;
    const destinations={ArrowLeft:index===0?last:index-1,ArrowRight:index===last?0:index+1,Home:0,End:last};
    if(!Object.hasOwn(destinations,event.key))return;
    event.preventDefault();
    const next=detailTabs[destinations[event.key]];
    showTab(next.dataset.tab);next.focus();
  });
}
$('days-edit-toggle').addEventListener('click',()=>setEditing(!editing));
$('sync-missing-close').addEventListener('click',()=>{const cell=[...$('sync-strip').children].find(item=>item.dataset.day===syncDay);closeSyncDay();if(cell)cell.focus({preventScroll:true});});
document.addEventListener('keydown',event=>{
  if(event.defaultPrevented||event.key!=='Escape'||$('view-member').hidden||!$('revoke-dialog').hidden)return;
  if(event.target instanceof Element&&event.target.closest('select'))return;
  closeDetail();
});
const overviewFilter=createRangeFilter(()=>{if(view==='overview')loadOverview();},7);
$('overview-range').append(overviewFilter.el);
const detailFilter=createRangeFilter(()=>{if(detailData)refreshDetail();},30);
$('detail-range').append(detailFilter.el);
for(const button of $('chart-mode').querySelectorAll('button'))button.onclick=()=>{
  chartType=button.value;for(const mode of $('chart-mode').children)mode.setAttribute('aria-pressed',String(mode===button));renderChart(chartDays);
};
bindChartTooltip($('chart'));
bindChartTooltip($('detail-trend'));
window.addEventListener('popstate',()=>{
  const entry=memberHash();
  if(entry)openMember(entry.id,null,entry.tab,true);
  else if(!$('view-member').hidden)closeDetail(true);
});
showDashboard();showView('overview');
api('/admin/api/overview').catch(handleError);
const initialMember=memberHash();
if(initialMember)openMember(initialMember.id,null,initialMember.tab,true);`;

export const ADMIN_HTML = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ClickPulse 管理台</title>
<style>
:root {
  --bg:#f5f6f8; --surface:#fff; --surface-2:#f0f2f5; --surface-3:#f8f9fb;
  --selected:#e9edf2; --pressed:#e1e6ed;
  --line:#e2e6ec; --line-2:#eef1f5; --control:#d1d8e2;
  --ink:#111a2b; --ink-2:#39424f; --muted:#68717f; --faint:#9ea6b2;
  --brand:#2563eb; --brand-hover:#1d4ed8; --brand-soft:#eaf1ff; --brand-line:#c9dbff; --brand-fg:#fff;
  --key:#2563eb; --mouse:#0ea5e9;
  --accent:var(--brand); --accent-hover:var(--brand-hover); --accent-soft:var(--brand-soft); --accent-fg:var(--brand-fg);
  --ok:#15803d; --ok-soft:#edf9f1; --warn:#a16207; --warn-soft:#fdf6e6;
  --danger:#dc2626; --danger-hover:#b91c1c; --danger-soft:#fdf1f1; --danger-fg:#fff;
  --radius:8px; --radius-sm:6px;
  --shadow-1:0 1px 2px rgba(16,24,40,.05);
  --shadow-2:0 18px 40px -20px rgba(16,24,40,.38);
  --mono:ui-monospace,"SFMono-Regular","Cascadia Mono",Consolas,monospace;
  font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",Inter,system-ui,sans-serif;
  color-scheme:light; color:var(--ink); background:var(--bg); accent-color:var(--brand);
  -webkit-font-smoothing:antialiased; text-rendering:optimizeLegibility;
}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;font-size:14px;line-height:1.55}
button,input,select{font:inherit;color:inherit}
input[type=number]{appearance:textfield;-moz-appearance:textfield}
input[type=number]::-webkit-inner-spin-button,input[type=number]::-webkit-outer-spin-button{appearance:none;margin:0}
button,select{cursor:pointer}
button:disabled{cursor:default}
[hidden]{display:none!important}
:focus-visible{outline:2px solid var(--brand);outline-offset:2px}
::selection{background:var(--brand-soft);color:var(--ink)}
.mono{font-family:var(--mono);font-size:12px;letter-spacing:-.01em}

/* ---------- shell ---------- */
.app{display:grid;grid-template-columns:236px minmax(0,1fr);min-height:100vh}
.sidebar{position:sticky;top:0;height:100dvh;display:flex;flex-direction:column;padding:20px 14px 14px;background:var(--bg);border-right:1px solid var(--line)}
.side-brand{display:flex;align-items:center;gap:10px;padding:2px 10px 17px;margin-bottom:12px;border-bottom:1px solid var(--line)}
.side-brand .mark{width:32px;height:32px;box-shadow:none}
.mark{display:grid;place-items:center;width:30px;height:30px;border-radius:8px;background:var(--brand);color:#fff;flex:none;box-shadow:var(--shadow-1)}
.mark svg{width:17px;height:17px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.side-brand strong{display:block;font-size:14.5px;line-height:1.2;font-weight:600;letter-spacing:-.01em}
.side-brand div span{display:block;margin-top:2px;color:var(--muted);font-size:11px;letter-spacing:.02em}
.nav{display:grid;gap:4px}
.nav-group{padding:0 12px 4px;color:var(--muted);font-size:11.5px;font-weight:600;letter-spacing:.06em}
#page-title:focus{outline:none}
.nav button{display:flex;align-items:center;gap:10px;min-height:42px;padding:7px 12px;border:0;border-radius:var(--radius-sm);background:transparent;color:var(--ink-2);font-size:14px;font-weight:500;text-align:left;white-space:nowrap;transition:background-color .12s,color .12s}
.nav-icon{width:16px;height:16px;flex:none;fill:none;stroke:currentColor;stroke-width:1.65;stroke-linecap:round;stroke-linejoin:round;color:var(--muted)}
.nav button:hover{background:var(--surface-2);color:var(--ink)}
.nav button[aria-current=page]{background:var(--surface);color:var(--ink);font-weight:600;box-shadow:inset 0 0 0 1px var(--line)}
.nav button[aria-current=page] .nav-icon{color:var(--brand)}
.nav button[aria-current=page]:hover,.nav button:active{background:var(--pressed)}
.nav button:active{transition-duration:0s}
.side-foot{margin-top:auto;padding-top:10px;border-top:1px solid var(--line)}
.btn.side-logout{width:100%;min-height:40px;gap:9px;justify-content:flex-start;border-color:transparent;background:transparent;color:var(--muted);padding-inline:10px}
.btn.side-logout:not(:disabled):hover{background:var(--surface-2);color:var(--ink)}
.btn.side-logout:not(:disabled):active{background:var(--pressed)}
.main{min-width:0}
.topbar,.content{width:100%;max-width:1180px;margin-inline:auto;padding-inline:clamp(20px,3.6vw,36px)}
.topbar{display:flex;align-items:flex-end;justify-content:space-between;gap:16px;padding-top:24px;padding-bottom:18px}
.topbar h1{margin:0;font-size:22px;line-height:1.2;font-weight:600;letter-spacing:-.025em}
.topbar p{margin:4px 0 0;color:var(--muted);font-size:12.5px}
body[data-view=member] .tb-title{display:none}
.content{padding-bottom:56px}
.view{display:grid;gap:20px}

/* ---------- kpi ---------- */
.kpis{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));border-block:1px solid var(--line)}
#overview-kpis{grid-template-columns:repeat(5,minmax(0,1fr))}
.kpi{min-width:0;padding:16px 18px;border-inline-start:1px solid var(--line-2)}
button.kpi{appearance:none;background:transparent;border:0;border-inline-start:1px solid var(--line-2);font:inherit;color:inherit;text-align:left;cursor:pointer}
button.kpi span::after{content:'→';margin-left:7px;color:var(--brand)}
button.kpi:hover,button.kpi:focus-visible{background:var(--brand-soft)}
.kpi:first-child{padding-inline-start:0;border-inline-start:0}
.kpi:last-child{padding-inline-end:0}
.kpi span,.kpi small{display:block;color:var(--muted);font-size:12px;font-weight:500;line-height:1.5}
.kpi strong{display:block;margin:4px 0 3px;font-size:26px;line-height:1.1;font-weight:600;letter-spacing:-.025em;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.kpi small{font-variant-numeric:tabular-nums}
.legend{display:flex;align-items:center;gap:12px;color:var(--muted);font-size:11.5px;white-space:nowrap}
.legend span{display:inline-flex;align-items:center;gap:5px}
.legend i{width:8px;height:8px;border-radius:2px;display:block}
.legend .k{background:var(--key)}
.legend .m{background:var(--mouse)}

/* ---------- panels ---------- */
.panel{min-width:0;background:var(--surface);border:1px solid var(--line);border-radius:var(--radius);overflow:clip}
.panel-head{display:flex;align-items:flex-start;justify-content:space-between;gap:14px;padding:15px 18px}
.panel-head h2,.panel-head h3{margin:0;font-size:14.5px;line-height:1.4;font-weight:600;letter-spacing:-.01em}
.panel-head p{margin:3px 0 0;color:var(--muted);font-size:12px;line-height:1.6;max-width:52ch}
.panel-tools{display:flex;align-items:center;justify-content:flex-end;gap:14px;flex-wrap:wrap}
.range-filter{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.range-filter .select-wrap{min-width:112px}
.range-edit{max-width:190px;overflow:hidden;text-overflow:ellipsis;font-variant-numeric:tabular-nums}
.range-calendar{width:min(340px,calc(100vw - 32px));max-height:90dvh;padding:20px;border:1px solid var(--control);border-radius:var(--radius);background:var(--surface);color:var(--ink);box-shadow:var(--shadow-2)}
.range-calendar[open]{animation:calendar-in .16s ease-out}
@keyframes calendar-in{from{opacity:0;transform:translateY(6px) scale(.985)}}
.range-calendar::backdrop{background:rgba(14,22,35,.32)}
.range-calendar h3{margin:0 0 14px;font-size:16px}
.range-ends,.month-nav,.range-calendar footer{display:flex;align-items:center;gap:8px}
.range-ends button{flex:1;padding:8px 10px;text-align:left;background:var(--surface-2);border:1px solid var(--line);border-radius:var(--radius-sm);color:var(--muted);font-size:11px}
.range-ends button[aria-pressed=true]{border-color:var(--brand);background:var(--brand-soft)}
.range-ends strong{display:block;color:var(--ink);font-size:14px;font-variant-numeric:tabular-nums}
.month-nav{justify-content:space-between;margin:15px 0 8px}
.month-nav input{min-width:0;max-width:65%;font:inherit;color:var(--ink);background:var(--surface);border:0}
.weekdays,.calendar-days{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));text-align:center}
.weekdays{font-size:11px;color:var(--muted);padding:5px 0}
.calendar-days{min-height:204px;align-content:start;row-gap:2px}
.calendar-days button{height:32px;border:0;background:transparent;color:var(--ink);border-radius:4px;font:inherit;font-variant-numeric:tabular-nums}
.calendar-days button:disabled{color:var(--faint);opacity:.6}
.calendar-days .in-range,.calendar-days button:enabled:not(.selected):hover{background:var(--brand-soft)}
.calendar-days .selected,.calendar-days .selected:hover{background:var(--brand);color:var(--brand-fg)}
.range-calendar footer{border-top:1px solid var(--line);padding-top:12px;justify-content:flex-end}
.range-calendar footer small{margin-right:auto;color:var(--muted)}
.hud-tooltip{position:fixed;left:0;top:0;z-index:60;pointer-events:none;display:grid;gap:6px;min-width:176px;padding:10px 12px;border:1px solid var(--control);border-radius:var(--radius-sm);background:var(--surface);color:var(--ink);box-shadow:var(--shadow-2);font-size:12px;line-height:1.45;font-variant-numeric:tabular-nums}
.hud-tooltip .hud-day{font-weight:600;font-size:13px}
.hud-tooltip .hud-total{color:var(--muted);font-size:11px;margin-top:-2px}
.hud-tooltip .hud-row{display:flex;align-items:center;gap:7px}
.hud-tooltip .hud-row .dot{width:8px;height:8px;border-radius:2px;flex:none}
.hud-tooltip .hud-row .dot.key{background:var(--key)}
.hud-tooltip .hud-row .dot.mouse{background:var(--mouse)}
.hud-tooltip .hud-row b{margin-left:auto;font-weight:600}
.hud-tooltip .hud-row em{width:34px;text-align:right;color:var(--muted);font-style:normal}
.hud-tooltip .hud-bar{display:flex;height:4px;margin-top:1px;border-radius:2px;background:var(--mouse);overflow:hidden}
.hud-tooltip .hud-bar i{display:block;height:100%;background:var(--key)}
.grid-2{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr);gap:18px;align-items:start}
.grid-2.overview-grid{grid-template-columns:minmax(0,1.55fr) minmax(0,1fr);grid-template-areas:"chart recent" "sync recent"}
.overview-grid>.area-chart{grid-area:chart}
.overview-grid>.area-sync{grid-area:sync;display:flex;flex-direction:column}
.overview-grid>.area-recent{grid-area:recent}
.overview-grid .sync-facts{margin-top:auto}
.sync-strip{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));margin:0 18px 4px;border:1px solid var(--line);border-radius:var(--radius-sm);overflow:clip}
.sync-day{display:grid;justify-items:center;gap:3px;padding:10px 2px;border:0;border-inline-start:1px solid var(--line-2);background:transparent;white-space:nowrap;font:inherit;color:inherit;cursor:pointer;transition:background-color .12s}
.sync-day:first-child{border-inline-start:0}
.sync-day:hover:not(:disabled):not([aria-expanded="true"]){background:var(--surface-2)}
.sync-day:focus-visible{outline-offset:-3px}
.sync-day:disabled{cursor:default}
.sync-day b{font-size:12px;font-weight:600;font-variant-numeric:tabular-nums;color:var(--ink-2)}
.sync-day span{font-size:11px;color:var(--muted);font-variant-numeric:tabular-nums}
.sync-day[data-state="none"]{background:var(--surface-3)}
.sync-day[data-state="none"] b{color:var(--muted);font-weight:500}
.sync-day[data-state="none"] span{color:var(--faint)}
.sync-day[data-state="partial"],.sync-day[data-state="missing"]{box-shadow:inset 0 -2px 0 var(--warn)}
.sync-day[data-state="partial"] span{color:var(--warn)}
.sync-day[data-state="missing"]{box-shadow:inset 0 -2px 0 var(--danger)}
.sync-day[data-state="missing"] span{color:var(--danger)}
.sync-day[data-today="1"]{background:var(--surface-2)}
.sync-day[aria-expanded="true"]{background:var(--brand-soft)}
.sync-day[aria-expanded="true"] b{color:var(--ink)}
.sync-day[aria-expanded="true"] span{color:var(--ink-2)}
.sync-disclosure{display:grid;grid-template-rows:1fr;opacity:1;transition:grid-template-rows .22s ease-out,opacity .18s ease-out}
.sync-disclosure[inert]{grid-template-rows:0fr;opacity:0}
.sync-clip{min-height:0;overflow:hidden}
.sync-missing{margin:10px 18px 14px;border:0;border-top:1px solid var(--line-2);border-radius:0;background:transparent;overflow:clip}
.sync-missing-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding:12px 0 8px}
.sync-missing-head h3{margin:0;font-size:13px;line-height:1.4}
.sync-missing-head p{margin:2px 0 0;color:var(--muted);font-size:11.5px;line-height:1.6}
.sync-missing .recent-table{max-height:340px;overflow:auto}
.sync-missing .recent-table th{position:sticky;top:0;z-index:1;background:var(--surface);border-block:0;box-shadow:inset 0 -1px 0 var(--line-2),inset 0 1px 0 var(--line-2)}
.sync-missing .recent-table td:first-child{max-width:22ch}
.sync-missing .empty{padding:16px 0}
.row-link{display:inline;padding:0;border:0;background:none;color:var(--ink);font:inherit;font-weight:600;text-align:left;cursor:pointer;text-decoration:underline;text-decoration-color:transparent;text-underline-offset:3px}
.row-link:hover{color:var(--brand);text-decoration-color:var(--brand)}
.row-link:focus-visible{outline:2px solid var(--brand);outline-offset:2px;border-radius:3px}
.row-sub{display:block;margin-top:1px;color:var(--muted);font-size:11px}
.sync-facts{margin:0;padding:6px 18px 14px;color:var(--muted);font-size:11.5px;line-height:1.7}
.sync-facts b{color:var(--ink);font-weight:600;font-variant-numeric:tabular-nums}
.invitation-grid{grid-template-columns:minmax(230px,.72fr) minmax(0,1.78fr)}

/* ---------- chart ---------- */
.chart-controls{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:0 18px 12px}
.chart-mode{display:inline-flex;padding:2px;background:var(--surface-2);border:1px solid var(--line);border-radius:var(--radius-sm)}
.chart-mode button{border:0;border-radius:4px;background:transparent;color:var(--muted);font-size:12px;padding:5px 10px;white-space:nowrap}
.chart-mode button[aria-pressed=true]{color:var(--ink);background:var(--surface);box-shadow:var(--shadow-1)}
.chart-lines{position:absolute;width:100%;height:100%;inset:0;overflow:visible;pointer-events:none}
.chart-lines polyline{fill:none;stroke-width:2;stroke-linejoin:round;vector-effect:non-scaling-stroke}
.line-dot{position:absolute;left:50%;width:5px;height:5px;margin-left:-2.5px;border-radius:50%;transform:translateY(50%);pointer-events:none;box-shadow:0 0 0 2px var(--surface)}
.chart{padding:18px 18px 32px}
.chart-plot{position:relative;display:grid;grid-template-columns:repeat(var(--cols,7),minmax(0,1fr));height:232px;align-items:end;border-bottom:1px solid var(--line);background-image:linear-gradient(to top,var(--line-2) 1px,transparent 1px);background-size:100% 25%;background-position:0 0}
.chart .col{position:relative;height:100%;display:flex;align-items:flex-end;justify-content:center}
.chart .bar{position:relative;width:min(48%,32px);min-height:2px;display:flex;flex-direction:column;justify-content:flex-end;border-radius:3px 3px 0 0;overflow:hidden;transition:filter .12s}
.chart .col:hover .bar,.chart .col.hover .bar{filter:brightness(1.08) saturate(1.15)}
.chart .col.hover .lab{color:var(--brand-hover);font-weight:600}
.chart .seg{display:block;width:100%}
.chart .seg.key{background:var(--key)}
.chart .seg.mouse{background:var(--mouse);box-shadow:inset 0 1px 0 rgba(255,255,255,.36)}
.chart .lab,.chart-value{position:absolute;left:50%;transform:translateX(-50%);color:var(--muted);font-size:11.5px;white-space:nowrap;font-variant-numeric:tabular-nums}
.chart .lab{top:calc(100% + 7px)}
.chart-value{bottom:calc(100% + 3px);color:var(--ink-2);font-weight:500;font-size:11px}
.chart .col.today .lab{color:var(--brand-hover);font-weight:600}

/* ---------- tables ---------- */
.table-wrap{overflow:auto;max-width:100%}
table{width:100%;border-collapse:collapse;font-size:13px}
th{color:var(--muted);font-size:12px;font-weight:500;text-align:left;padding:8px 14px;border-block:1px solid var(--line-2);white-space:nowrap}
td{padding:8px 14px;border-bottom:1px solid var(--line-2);color:var(--ink-2);white-space:nowrap;vertical-align:middle}
tbody tr:hover,tbody tr:focus-within{background:var(--surface-2)}
tbody tr:last-child td{border-bottom:0}
tfoot td{background:var(--surface-3);color:var(--ink);font-weight:600;border-top:1px solid var(--line);border-bottom:0}
td strong{color:var(--ink);font-weight:600}
th.num,.num{text-align:right;font-variant-numeric:tabular-nums}
.strong-num{color:var(--ink);font-weight:600;font-variant-numeric:tabular-nums}
.soft-num{color:var(--ink-2);font-variant-numeric:tabular-nums}
.member-cell{display:flex;flex-direction:column;align-items:flex-start;gap:1px;min-width:0}
.member-name{display:block;color:var(--ink);font-weight:600}
.member-id .id-short{display:none}
.member-id{display:block;max-width:100%;overflow:hidden;text-overflow:ellipsis;color:var(--muted);font-family:var(--mono);font-size:11px;letter-spacing:-.01em}
.cell-split,.day-stamp{display:block;margin-top:1px;color:var(--muted);font-size:11.5px;font-variant-numeric:tabular-nums}
.muted{color:var(--muted)}
.row-action{text-align:right;width:1%}
.recent-table td:first-child{max-width:18ch;overflow:hidden;text-overflow:ellipsis}
.ledger th,.ledger td{padding-inline:11px}

/* ---------- buttons ---------- */
.btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:34px;padding:5px 12px;border:1px solid var(--control);border-radius:var(--radius-sm);background:var(--surface);color:var(--ink-2);font-size:13px;font-weight:500;line-height:1.4;white-space:nowrap;transition:background-color .12s,border-color .12s,color .12s,transform .1s}
.btn.spinning::before{content:"";width:13px;height:13px;border:2px solid var(--control);border-top-color:var(--brand);border-radius:50%;animation:spin .6s linear infinite;flex:none}
@keyframes spin{to{transform:rotate(360deg)}}
.btn:not(:disabled):hover{border-color:var(--faint);background:var(--surface-2);color:var(--ink)}
.btn:not(:disabled):active{transform:translateY(1px);transition-duration:0s}
.btn:disabled{opacity:.5}
.btn.primary{background:var(--brand);border-color:var(--brand);color:var(--brand-fg)}
.btn.primary:not(:disabled):hover{background:var(--brand-hover);border-color:var(--brand-hover);color:var(--brand-fg)}
.btn.ghost,.row-action .btn{border-color:transparent;background:transparent;box-shadow:none;color:var(--brand)}
.btn.ghost:not(:disabled):hover,.row-action .btn:not(:disabled):hover{background:var(--brand-soft)}
.row-action .btn{border-color:var(--line);color:var(--ink-2)}
.row-action .btn:not(:disabled):hover{border-color:var(--brand-line);background:var(--brand-soft);color:var(--brand-hover)}
.btn.danger{color:var(--danger-fg);border-color:var(--danger);background:var(--danger)}
.btn.danger:not(:disabled):hover{background:var(--danger-hover);border-color:var(--danger-hover);color:var(--danger-fg)}
.row-action .btn.danger{color:var(--danger);border-color:var(--line);background:transparent}
.row-action .btn.danger:not(:disabled):hover,.row-action .btn.armed{background:var(--danger-soft);border-color:var(--danger-soft);color:var(--danger)}
.btn.sm{min-height:28px;padding:3px 10px;font-size:12px}
.btn.icon{width:32px;padding:0;font-size:17px;font-weight:400;line-height:1;box-shadow:none;border-color:transparent}
.save-day{min-width:64px}

/* ---------- forms ---------- */
.field{display:grid;gap:6px;color:var(--ink-2);font-size:12.5px;font-weight:500}
.field small{font-weight:400;color:var(--muted);font-size:11.5px;line-height:1.6}
.input,.select-wrap select,.day-input{width:100%;height:36px;padding:0 11px;border:1px solid var(--control);border-radius:var(--radius-sm);background:var(--surface);color:var(--ink);font-size:13px;font-weight:400;font-variant-numeric:tabular-nums;transition:border-color .12s,box-shadow .12s,background .12s}
.input:hover,.select-wrap select:hover,.day-input:hover{border-color:var(--faint)}
.input:focus,.select-wrap select:focus,.day-input:focus{border-color:var(--brand);outline:none;box-shadow:0 0 0 3px var(--brand-soft)}
.input:user-invalid,.day-input:user-invalid{border-color:var(--danger);box-shadow:0 0 0 3px var(--danger-soft)}
.input::placeholder{color:var(--muted);opacity:1}
.input:disabled,.select-wrap select:disabled,.day-input:disabled{background:var(--surface-2);color:var(--muted)}
.select-wrap{position:relative;display:block;min-width:0}
.select-wrap select{appearance:none;padding-right:30px}
.select-wrap::after{content:"";position:absolute;right:12px;top:50%;width:6px;height:6px;border-right:1.5px solid var(--muted);border-bottom:1.5px solid var(--muted);transform:translateY(-70%) rotate(45deg);pointer-events:none}
.select-wrap select option{background:var(--surface);color:var(--ink)}
@supports (appearance:base-select) and selector(::picker(select)){
  .select-wrap select,.select-wrap select::picker(select){appearance:base-select}
  .select-wrap::after{display:none}
  .select-wrap select{align-items:center;padding-right:11px}
  .select-wrap select::picker-icon{color:var(--muted)}
  .select-wrap select:open{border-color:var(--brand)}
  .select-wrap select::picker(select){margin-block:4px;padding:4px;border:1px solid var(--control);border-radius:var(--radius);background:var(--surface);color:var(--ink);box-shadow:var(--shadow-2);max-block-size:min(420px,50dvh);max-inline-size:calc(100vw - 24px);overflow:auto}
  .select-wrap select::picker(select){opacity:0;transform:translateY(-4px);transition:opacity .14s ease-out,transform .14s ease-out,display .14s allow-discrete,overlay .14s allow-discrete}
  .select-wrap select:open::picker(select){opacity:1;transform:translateY(0)}
  @starting-style{.select-wrap select:open::picker(select){opacity:0;transform:translateY(-4px)}}
  .select-wrap select option{min-height:32px;padding:5px 8px;border-radius:4px;gap:7px;font-size:13px;overflow-wrap:anywhere}
  .select-wrap select option:checked{background:var(--selected);font-weight:600}
  .select-wrap select option:hover,.select-wrap select option:focus-visible{background:var(--brand-soft);outline:none}
  .select-wrap select option::checkmark{color:var(--brand-hover)}
}
.search{display:flex;align-items:center;gap:8px}
.search .input{width:220px}
.form-grid{display:grid;gap:14px;padding:16px}
.pager{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:11px 14px;border-top:1px solid var(--line);font-size:12px;color:var(--muted)}
.pager-controls{display:flex;align-items:center;gap:8px}
.pager-size{width:84px}
.pager-size select{height:30px;font-size:12px}

/* ---------- status ---------- */
.pill{display:inline-flex;align-items:center;gap:5px;padding:1px 8px;border:1px solid transparent;border-radius:5px;font-size:11.5px;font-weight:500;white-space:nowrap}
.pill::before{content:"";width:5px;height:5px;border-radius:50%;background:currentColor;flex:none;opacity:.9}
.pill.active{background:var(--ok-soft);border-color:#cdebd8;color:var(--ok)}
.pill.full{background:var(--warn-soft);border-color:#f2e2b8;color:var(--warn)}
.pill.expired{background:var(--surface-2);border-color:var(--line);color:var(--muted)}
.pill.revoked{background:var(--danger-soft);border-color:#f6d3d3;color:var(--danger)}
.pill.role{background:var(--brand-soft);border-color:var(--brand-line);color:var(--brand-hover)}
.pill.role::before{display:none}
.pill.private{background:var(--surface-2);border-color:var(--line);color:var(--muted)}
.empty{padding:26px 15px;text-align:center;color:var(--muted);font-size:13px}
.generated{margin:14px 16px 16px;padding:12px;border:1px solid var(--brand-line);border-radius:var(--radius-sm);background:var(--brand-soft)}
.generated-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:8px}
.generated-head strong,.generated-head span{font-size:12px;font-weight:500}
.generated-head span{color:var(--warn)}
.code-list{display:grid;gap:6px}
.code-row{display:flex;align-items:center;gap:8px}
.code-row code{flex:1;min-width:0;overflow-wrap:anywhere;color:var(--ink);font:500 12.5px/1.5 var(--mono)}
#copy-all{margin-top:10px}
.hint{margin:6px 0 0;color:var(--muted);font-size:12px;line-height:1.65}
.hint.warn{color:var(--warn);font-weight:500}
.tag{margin-left:6px;padding:1px 6px;border-radius:4px;background:var(--warn-soft);color:var(--warn);font-size:11px;font-weight:500}
.toast{position:fixed;z-index:40;bottom:20px;right:20px;max-width:min(420px,calc(100% - 32px));margin:0;padding:11px 16px;border-radius:var(--radius-sm);background:var(--ink);color:var(--surface);box-shadow:var(--shadow-2);font-size:13px}
.toast.error{background:var(--danger);color:var(--danger-fg)}
/* ---------- admin sign-in ---------- */
.login{
  --login-navy:#10294a;--login-navy-deep:#081a31;--login-ink:#f4f8ff;--login-soft:#a9c2e0;--login-line:rgba(157,190,232,.16);--login-wash:rgba(231,239,250,.72);
  --brand:#2154c9;--brand-hover:#1746b3;--control:#7b899d;--muted:#58667e;
  display:grid;grid-template-columns:minmax(0,45fr) minmax(0,55fr);min-height:100vh;min-height:100dvh;background:var(--surface)
}
.login-aside{
  position:relative;isolation:isolate;overflow:hidden;display:flex;flex-direction:column;gap:clamp(24px,4vh,48px);padding:clamp(26px,4.2vw,58px);color:var(--login-ink);
  background:
    radial-gradient(58% 46% at 8% 0%,rgba(91,143,222,.22),transparent 62%),
    radial-gradient(52% 46% at 96% 92%,rgba(58,168,182,.15),transparent 68%),
    linear-gradient(155deg,var(--login-navy) 0%,var(--login-navy-deep) 100%)
}
.login-aside::before{content:"";position:absolute;inset:0;z-index:0;pointer-events:none;opacity:.9;
  background-image:linear-gradient(to right,var(--login-line) 1px,transparent 1px),linear-gradient(to bottom,var(--login-line) 1px,transparent 1px);
  background-size:clamp(34px,4.4vw,52px) clamp(34px,4.4vw,52px);background-position:center;
  mask-image:radial-gradient(83% 68% at 46% 49%,#000 23%,rgba(0,0,0,.55) 55%,transparent 88%)
}
.login-aside::after{content:"";position:absolute;z-index:0;top:-20%;bottom:-20%;left:-46%;width:42%;pointer-events:none;
  background:linear-gradient(90deg,transparent,rgba(168,203,255,.05) 45%,rgba(196,224,255,.085) 50%,transparent);
  animation:login-scan 19s ease-in-out infinite
}
@keyframes login-scan{0%{transform:translateX(0) skewX(-14deg)}55%,100%{transform:translateX(350%) skewX(-14deg)}}
.login-aside>*{position:relative;z-index:1}
.login-brand{display:flex;align-items:center;gap:12px;animation:login-rise .6s .04s cubic-bezier(.2,.7,.3,1) both}
.login-brand .mark{width:42px;height:42px;border-radius:12px;background:linear-gradient(160deg,#dceaff,#b6d0f7);color:#122a4c;box-shadow:inset 0 1px 0 rgba(255,255,255,.9),0 10px 24px -14px rgba(0,0,0,.6)}
.login-brand .mark svg{width:24px;height:24px;stroke-width:1.6}
.login-brand strong{display:block;font-size:18.5px;line-height:1.1;letter-spacing:-.025em}
.login-brand div span{display:block;margin-top:3px;color:var(--login-soft);font-size:11.5px;letter-spacing:.04em}
.login-signal{display:block;width:100%;height:auto;margin-block:auto;fill:none;stroke-linecap:round;stroke-linejoin:round;animation:login-rise .7s .12s cubic-bezier(.2,.7,.3,1) both}
.signal-line{fill:none;stroke:url(#pulse-stroke);stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round;vector-effect:non-scaling-stroke}
.signal-echo{fill:none;stroke:#69c9d2;stroke-width:1.5;opacity:.4;stroke-linecap:round;stroke-linejoin:round;vector-effect:non-scaling-stroke}
.signal-energy,.signal-orb{stroke:#edf6ff;animation:signal-trace 9s linear infinite}
.signal-energy{stroke-width:3.5;stroke-dasharray:28 972;opacity:.58}
.signal-orb{stroke-width:6;stroke-dasharray:.1 999.9;stroke-dashoffset:-28;animation-name:signal-head}
@keyframes signal-head{to{stroke-dashoffset:-1028}}
@keyframes signal-trace{to{stroke-dashoffset:-1000}}
.signal-node-ring{fill:none;stroke:#b7d3ff;stroke-width:1.2;opacity:.5;transform-box:fill-box;transform-origin:center;animation:signal-pulse 5.2s ease-out infinite}
.signal-node-core{fill:#f2f8ff}
@keyframes signal-pulse{0%{transform:scale(.5);opacity:.55}70%,100%{transform:scale(1.6);opacity:0}}
.login-foot{margin:0;color:var(--login-soft);font-size:11.5px;letter-spacing:.02em;animation:login-rise .6s .1s cubic-bezier(.2,.7,.3,1) both}
@keyframes login-rise{from{opacity:0;transform:translateY(9px)}to{opacity:1;transform:none}}
.login-main{position:relative;display:flex;align-items:center;justify-content:center;padding:clamp(32px,6vw,76px);background:radial-gradient(120% 80% at 100% 0%,var(--login-wash),transparent 58%),var(--surface)}
.login-form{display:grid;width:min(100%,398px);gap:0}
.login-form h1{margin:0;font-size:clamp(34px,3.4vw,41px);line-height:1.14;font-weight:600;letter-spacing:-.04em;text-wrap:balance;animation:login-rise .6s .1s cubic-bezier(.2,.7,.3,1) both}
.login-hint{margin:12px 0 30px;color:var(--muted);font-size:14.5px;line-height:1.65;animation:login-rise .6s .15s cubic-bezier(.2,.7,.3,1) both}
.login-help{margin:16px 0 0;color:var(--muted);font-size:12px;line-height:1.6;animation:login-rise .6s .32s cubic-bezier(.2,.7,.3,1) both}
.login-form .field{gap:8px;margin-bottom:18px;font-size:13px;font-weight:600;letter-spacing:.01em;animation:login-rise .6s .2s cubic-bezier(.2,.7,.3,1) both}
.login-form .input{height:52px;padding-inline:15px;border-radius:10px;font-size:16px;background:var(--surface);border-color:var(--control);box-shadow:inset 0 1px 2px rgba(16,24,40,.04);caret-color:var(--brand);transition:border-color .16s ease,box-shadow .16s ease,background-color .16s ease}
.login-form .input:hover{border-color:var(--muted)}
.login-form .input:focus{border-color:var(--brand);box-shadow:0 0 0 3px var(--brand-soft),inset 0 1px 2px rgba(16,24,40,.03);outline:none}
.login-form .input:is(:user-invalid,[aria-invalid="true"]){border-color:var(--danger);box-shadow:0 0 0 3px var(--danger-soft)}
.login-form .btn{position:relative;width:100%;min-height:52px;margin-top:2px;border-radius:10px;font-size:15.5px;font-weight:600;letter-spacing:.01em;box-shadow:0 1px 2px rgba(16,24,40,.16),inset 0 1px 0 rgba(255,255,255,.16);transition:background-color .16s ease,border-color .16s ease,box-shadow .16s ease,transform .1s ease;animation:login-rise .6s .26s cubic-bezier(.2,.7,.3,1) backwards}
.login-form .btn.primary:not(:disabled):hover{box-shadow:0 8px 20px -10px rgba(33,84,201,.65),inset 0 1px 0 rgba(255,255,255,.2)}
.login-form .btn.primary:not(:disabled):active{box-shadow:0 1px 2px rgba(16,24,40,.2),inset 0 1px 2px rgba(0,0,0,.12)}
.login-form .btn.spinning{opacity:.9;cursor:progress}
.login-form .btn.spinning::before{position:absolute;right:calc(50% + 37px);top:50%;margin-top:-6.5px;border-color:transparent;border-top-color:currentColor;border-right-color:currentColor}
.login-error{display:flex;gap:8px;margin:0 0 16px;color:var(--danger);font-size:13px;font-weight:500;line-height:1.55;animation:login-error-in .22s ease-out}
.login-error::before{content:"!";display:grid;place-items:center;flex:none;width:15px;height:15px;margin-top:2px;border:1.5px solid currentColor;border-radius:50%;font-size:10px;font-weight:700;line-height:1}
@keyframes login-error-in{from{opacity:0;transform:translateY(-3px)}}

/* ---------- member detail ---------- */
.detail-head{display:grid;gap:14px}
.crumb{display:inline-flex;align-items:center;gap:6px;justify-self:start;align-self:start;border:0;background:none;padding:0;color:var(--muted);font-size:12.5px;font-weight:500}
.crumb:hover{color:var(--brand-hover)}
.detail-identity{display:flex;align-items:center;gap:14px;flex-wrap:wrap}
.avatar{display:grid;place-items:center;width:46px;height:46px;flex:none;border:1px solid var(--brand-line);border-radius:12px;background:var(--brand-soft);color:var(--brand-hover);font-size:17px;font-weight:600}
.detail-name-block{min-width:0}
.detail-identity h1{margin:0;font-size:23px;line-height:1.2;font-weight:600;letter-spacing:-.02em;overflow-wrap:anywhere}
.meta-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:5px}
.detail-actions{margin-left:auto;display:flex;gap:8px;flex-wrap:wrap}
.tabs{display:flex;gap:2px;border-bottom:1px solid var(--line);overflow-x:auto}
.tabs button{display:inline-flex;align-items:center;gap:6px;border:0;border-bottom:2px solid transparent;background:none;padding:9px 13px;color:var(--muted);font-weight:500;font-size:13px;white-space:nowrap;transition:color .12s,border-color .12s}
.tabs button:hover{color:var(--ink);background:var(--surface-2)}
.tabs button:active{background:var(--pressed)}
.tabs button:focus-visible{outline-offset:-3px}
.tabs button[aria-selected=true]{color:var(--ink);border-bottom-color:var(--brand);font-weight:600}
.tabs .count{padding:0 5px;border-radius:999px;background:var(--surface-2);color:var(--muted);font-size:11px;font-weight:500;font-variant-numeric:tabular-nums}
.tabs button[aria-selected=true] .count{background:var(--brand-soft);color:var(--brand-hover)}
#view-member [data-panel]{margin-top:16px}
.stat-row{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));border-block:1px solid var(--line)}
.stat{min-width:0;padding:14px 16px;border-inline-start:1px solid var(--line-2)}
.stat:first-child{padding-inline-start:0;border-inline-start:0}
.stat:last-child{padding-inline-end:0}
.stat span{display:block;font-size:11.5px;color:var(--muted);font-weight:500}
.stat strong{display:block;margin-top:2px;font-size:19px;line-height:1.25;font-weight:600;letter-spacing:-.01em;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.stat-note{display:block;margin-top:3px;color:var(--muted);font-size:11.5px;font-variant-numeric:tabular-nums}
.detail-stack{display:grid;gap:18px;margin-top:16px}
.detail-split{grid-template-columns:minmax(0,1.12fr) minmax(0,1fr);align-items:start}
.facts{margin:0;padding:0 16px 12px;display:grid}
.facts>div{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:14px;align-items:baseline;padding:9px 0;border-bottom:1px solid var(--line-2)}
.facts>div:last-child{border-bottom:0}
.facts dt{color:var(--muted);font-size:12.5px}
.facts dd{margin:0;font-size:13px;text-align:right;font-variant-numeric:tabular-nums}
.facts dd .mono{font-size:11.5px;color:var(--muted)}
.trend{display:grid;grid-template-columns:repeat(var(--cols,30),minmax(0,1fr));align-items:stretch;gap:3px;height:132px;padding:12px 16px 8px}
.trend .tcol{display:flex;flex-direction:column;justify-content:flex-end;align-self:end;min-width:0;min-height:0;border-radius:2px;overflow:hidden}
.trend .tcol i{display:block;width:100%}
.trend .tcol .k{background:var(--key)}
.trend .tcol .m{background:var(--mouse)}
.trend .tcol.hover{filter:brightness(1.18) saturate(1.2)}
.trend .tcol[data-missing="1"]{height:14px;background:transparent;border:1px dashed var(--control)}
.trend .tcol[data-missing="1"].hover{border-color:var(--brand);filter:none}
.hud-empty{color:var(--muted);font-size:11.5px;line-height:1.5}
.drow-missing .day-date,.drow-missing td{color:var(--muted)}
.day-missing{font-size:12px;color:var(--muted);line-height:1.5}
.trend-foot{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:0 16px 12px;color:var(--muted);font-size:11.5px;font-variant-numeric:tabular-nums}
.mode-note{margin:3px 0 0;color:var(--muted);font-size:12px}
.mode-note.warn{color:var(--warn);font-weight:500}
.day-input{width:92px;height:30px;text-align:right;padding-inline:8px;justify-self:end}
.day-readonly{font-variant-numeric:tabular-nums;color:var(--ink);font-weight:500}
.day-date{display:block;font-variant-numeric:tabular-nums;font-family:var(--mono);font-size:12.5px}
.day-cell{display:grid;justify-items:end}
[data-panel=days] tfoot .num{text-align:right}

/* ---------- merge ---------- */
.merge-box{margin-top:16px;padding:16px;border:1px solid var(--line);border-inline-start:2px solid var(--danger);border-radius:var(--radius);background:var(--surface)}
.merge-head{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
.merge-head h3{margin:0;font-size:13.5px;font-weight:600}
.merge-flag{padding:2px 8px;border-radius:4px;background:var(--danger-soft);color:var(--danger);font-size:12px;font-weight:600}
.steps{display:flex;gap:8px;list-style:none;margin:14px 0;padding:0;font-size:11.5px;color:var(--muted);flex-wrap:wrap}
.steps li{padding:3px 10px;border-radius:99px;border:1px solid var(--line)}
.steps li.on{background:var(--brand);color:var(--brand-fg);border-color:var(--brand);font-weight:600}
.steps li.done{color:var(--ok);border-color:#cdebd8;background:var(--ok-soft)}
.merge-roles{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:14px 0}
.merge-roles>div{padding:12px;border-radius:var(--radius-sm);background:var(--surface-3);display:grid;gap:4px;align-content:start;min-width:0}
.merge-roles span{font-size:11.5px;color:var(--muted)}
.merge-roles strong{font-weight:600;overflow-wrap:anywhere}
.merge-roles code,.merge-roles .mono{font-family:var(--mono);font-size:11px;color:var(--muted);overflow-wrap:anywhere}
.impact{margin:12px 0;padding-left:18px;color:var(--ink-2);font-size:12.5px;line-height:1.75}
.actions-row{display:flex;gap:8px;flex-wrap:wrap}
.honor-panel{max-width:780px}
.honor-period{display:flex;align-items:center;gap:10px;font-size:13px;font-weight:600}
#honor-fields{margin:0;padding:0;border:0;min-inline-size:0}
.honor-table{min-width:485px}
.honor-table th:first-child{width:120px}
.honor-table th:nth-child(2){width:170px}
.honor-table th:last-child{width:70px}
.honor-table td{padding-block:7px}
.honor-table input[readonly]{background:var(--surface-2);color:var(--muted)}
.honor-table td:nth-child(2){font-variant-numeric:tabular-nums;white-space:nowrap}
.honor-actions{margin:16px 18px 0}
.panel-head .honor-note{margin-top:6px;font-size:12px;line-height:1.6;color:var(--faint);max-width:60ch}
#honor-status{min-height:1.4em;margin:8px 18px 16px}
#honor-status.honor-error{color:var(--danger)}
.merge-box .actions-row{margin-top:14px}
.merge-box .field{margin-top:14px}

/* ---------- modal ---------- */
.modal{position:fixed;inset:0;z-index:35;display:grid;place-items:center;padding:16px;background:rgba(11,18,32,.49)}
.modal-card{width:min(420px,100%);padding:20px;border:1px solid var(--control);border-radius:var(--radius);background:var(--surface);box-shadow:var(--shadow-2);animation:modal-in .12s ease-out}
@keyframes modal-in{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:translateY(0)}}
.modal-top,.modal-actions{display:flex;align-items:center;gap:12px}
.modal-top{justify-content:space-between}
.modal-actions{justify-content:flex-end;margin-top:16px}
.modal-card h2{margin:0;font-size:16px;font-weight:600}
.modal-card p{margin:8px 0 0;color:var(--muted);font-size:12.5px}
.modal-actions .btn{min-width:76px}


/* iteration-2 */
.detail-name-block{flex:1 1 220px;min-width:0}
body[data-view=member] .topbar{justify-content:flex-end;padding-top:20px;padding-bottom:2px}
.pill:not(.active):not(.full):not(.expired):not(.revoked):not(.role){background:var(--surface-2);border-color:var(--line);color:var(--muted)}
.members-table th.num,.members-table th:nth-child(6),.members-table th:last-child{width:1%}
.members-table th:first-child{width:auto}
.trend-axis{display:flex;justify-content:space-between;gap:8px;padding:0 16px 6px;color:var(--muted);font-size:11px;font-variant-numeric:tabular-nums}
.dbar{display:flex;height:7px;min-width:90px;border-radius:4px;background:var(--line-2);overflow:hidden}
.dbar i{display:block;height:100%}
.dbar .k{background:var(--key)}
.dbar .m{background:var(--mouse)}
.devlist{margin:0;padding:0 16px 10px;display:grid;list-style:none}
.devlist li{display:flex;align-items:baseline;justify-content:space-between;gap:12px;padding:8px 0;border-bottom:1px solid var(--line-2);font-size:12.5px;min-width:0}
.devlist li:last-child{border-bottom:0}
.devlist .dev-name{color:var(--ink-2);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.devlist .dev-time{color:var(--muted);font-variant-numeric:tabular-nums;white-space:nowrap;font-size:11.5px}
.devlist .empty-line{color:var(--muted);font-size:12.5px}
@media(max-width:1080px){
  #overview-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}
  #overview-kpis .kpi{padding-inline:16px}
  #overview-kpis .kpi:nth-child(odd){padding-inline-start:16px;border-inline-start:1px solid var(--line-2)}
  #overview-kpis .kpi:nth-child(-n+2){padding-inline-start:0;border-inline-start:0}
  #overview-kpis .kpi:nth-child(n+3){border-top:1px solid var(--line-2);padding-top:14px}
  #overview-kpis .kpi:last-child{grid-column:1/-1;border-inline-start:0;padding-inline-start:0}
  .member-id .id-full{display:none}
  .member-id .id-short{display:inline}
  .detail-split{grid-template-columns:minmax(0,1fr)}
  .invitation-grid{grid-template-columns:minmax(0,1fr)}
}
@media(max-width:960px){
  .grid-2{grid-template-columns:minmax(0,1fr)}
  .grid-2.overview-grid{grid-template-columns:minmax(0,1fr);grid-template-areas:"chart" "sync" "recent"}
  .invitation-grid{grid-template-columns:minmax(0,1fr)}
  .invitation-grid .form-grid{grid-template-columns:repeat(3,minmax(0,1fr));align-items:start}
  .invitation-grid .primary{grid-column:1/-1;justify-self:start}
}
@media(max-width:820px){
  .app{grid-template-columns:minmax(0,1fr)}
  .sidebar{position:static;height:auto;display:grid;grid-template-columns:1fr auto;align-items:center;gap:6px;padding:8px 14px;border-right:0;border-bottom:1px solid var(--line)}
  .side-brand{margin:0;padding:0;border:0}
  .side-brand strong{font-size:14px}
  .side-brand div span,.nav-group{display:none}
  .side-brand .mark{width:26px;height:26px}
  .side-foot{grid-area:1/2;margin:0;padding:0;border:0}
  .nav{grid-column:1/-1;grid-template-columns:repeat(4,minmax(0,1fr));margin-top:2px}
  .nav button{justify-content:center;gap:6px;padding-inline:4px}
  .nav button[aria-current=page]{background:transparent;box-shadow:inset 0 -2px var(--brand)}
  .topbar,.content{padding-inline:16px}
  .detail-actions{margin-left:0;width:100%}
}
@media(max-width:860px){
  .login{grid-template-columns:minmax(0,1fr);grid-template-rows:auto minmax(0,1fr)}
  .login-aside{min-height:132px;padding:22px 24px 20px;justify-content:space-between;gap:14px}
  .login-signal{position:absolute;right:-12px;bottom:4px;z-index:0;width:49%;height:100px;margin:0;pointer-events:none;opacity:.72}
  .signal-line{stroke-width:3.5}
  .login-main{align-items:flex-start;padding:38px 24px 48px}
  .login-form h1{font-size:clamp(32px,8vw,36px)}
  .login-hint{margin-bottom:26px}
}
@media(max-width:680px){
  .kpi{padding-inline:12px}
  .sync-strip{margin-inline:14px}
  .sync-day{padding-block:9px}
  .sync-day b,.sync-day span{font-size:clamp(10px,2.8vw,11px)}
  .stat-row{grid-template-columns:repeat(2,minmax(0,1fr))}
  .stat:nth-child(n+3){border-top:1px solid var(--line-2);padding-top:12px}
  .stat:nth-child(odd){padding-inline-start:0;border-inline-start:0}
  .form-grid{padding:14px}
  .invitation-grid .form-grid{grid-template-columns:minmax(0,1fr)}
  .invitation-grid .primary{justify-self:stretch}
  .merge-roles{grid-template-columns:1fr}
  .facts>div{grid-template-columns:minmax(0,1fr)}
  .facts dd{text-align:left}
  .panel-head{flex-wrap:wrap;align-items:flex-start}
  .range-calendar{padding:16px}
  .calendar-days button{height:36px}
  .tabs{flex-wrap:wrap;gap:2px;overflow:visible}
  .tabs button{padding:8px 9px;font-size:12.5px;flex:0 1 auto}
  .search{flex:1 1 100%;flex-wrap:wrap}
  .search .input{width:100%;flex:1 1 100%}
  .search .btn{flex:1 1 100%}
  table,thead,tbody,tfoot,tr,th,td{display:block}
  thead{display:none}
  tr{border-bottom:1px solid var(--line);padding:8px 0}
  td{display:flex;justify-content:space-between;gap:12px;border-bottom:0;padding:4px 0;white-space:normal}
  td[data-label]::before{content:attr(data-label);color:var(--muted);font-size:12px;flex:none}
  td.row-action{justify-content:flex-end;width:auto}
  .recent-table tr{padding-inline:14px}
  .recent-table td:first-child{max-width:none}
  .day-cell{justify-items:end}
  /* The "未上传" stamp already carries this on narrow screens; the extra line only adds height. */
  .drow-missing .day-missing{display:none}
  .member-id{max-width:100%}
  .members-table tbody tr{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:2px 16px;padding:10px 14px}
  .members-table tbody td{padding:3px 0}
  .members-table tbody td:first-child,.members-table td.row-action{grid-column:1/-1}
  .members-table tbody td:first-child{justify-content:flex-start;gap:10px}
  .members-table .member-cell{flex:1 1 auto;align-items:flex-start;text-align:left}
  .members-table td:nth-child(6){grid-column:1/-1}
  .nav button{font-size:12px;gap:4px;padding-inline:4px}
  .nav .nav-icon{width:13px;height:13px}
  .honor-table{display:table;min-width:344px;table-layout:fixed}
  .honor-table thead{display:table-header-group}
  .honor-table tbody{display:table-row-group}
  .honor-table tr{display:table-row;padding:0;border:0}
  .honor-table th,.honor-table td{display:table-cell;padding:7px 5px;border-bottom:1px solid var(--line-2)}
  .honor-table th:first-child{width:88px}
  .honor-table th:nth-child(2){width:94px}
  .honor-table th:last-child{width:55px}
  .honor-table td:nth-child(2){white-space:normal;overflow-wrap:anywhere}
  .honor-table .input,.honor-table .btn{padding-inline:5px}
  .trend{height:104px;gap:2px}
  .trend-foot{flex-direction:column;align-items:flex-start;gap:2px}
}
@media(prefers-color-scheme:dark){:root{
  --bg:#0b0e14; --surface:#12161f; --surface-2:#181d28; --surface-3:#0f131b;
  --line:#252b38; --line-2:#222834; --control:#3a4252;
  --selected:#222936; --pressed:#2b3443;
  --ink:#f2f5f9; --ink-2:#c6cdd9; --muted:#949dac; --faint:#6b7483;
  --brand:#5b8def; --brand-hover:#7ca6f5; --brand-soft:#17233a; --brand-line:#2b3d5e; --brand-fg:#0b0e14;
  --key:#4c7ee6; --mouse:#38bdf8;
  --ok:#4ade80; --ok-soft:#0d2417; --warn:#fbbf24; --warn-soft:#2a1f08;
  --danger:#f87171; --danger-hover:#fca5a5; --danger-soft:#2b1113; --danger-fg:#0b0e14;
  --shadow-1:0 1px 2px rgba(0,0,0,.4);
  --shadow-2:0 18px 40px -20px rgba(0,0,0,.7);
  color-scheme:dark;
}
  .login{--login-navy:#0a1730;--login-navy-deep:#070f1f;--login-soft:#9fb6d4;--login-line:rgba(150,184,226,.11);--login-wash:rgba(41,60,92,.3);--surface:#101722;--muted:#9aa8bb;--control:#65758d;--brand:#a9c3ff;--brand-hover:#c0d4ff;--brand-fg:#0d1728}
  .pill.active{border-color:#1d4d31}
  .pill.full{border-color:#4a3a12}
  .pill.revoked{border-color:#5a2226}
  .steps li.done{border-color:#1d4d31}
  .chart-mode button[aria-pressed=true]{background:var(--pressed);box-shadow:none}
}
@media(prefers-reduced-motion:reduce){
  .select-wrap select::picker(select){transition:none}
  *{transition:none!important;animation:none!important}
  .btn:not(:disabled):active{transform:none}
  .login-aside::after,.login-form .btn.spinning::before,.signal-node-ring,.signal-energy,.signal-orb{display:none}
}
</style></head>
<body>
<main id="login" class="login" aria-labelledby="login-title" hidden>
  <aside class="login-aside">
    <div class="login-brand"><span class="mark"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12h4l2-5 4 10 2-5h6"/></svg></span><div><strong>ClickPulse</strong><span>排行榜管理台</span></div></div>
    <svg class="login-signal" viewBox="0 52 560 200" aria-hidden="true" focusable="false">
        <defs>
          <path id="signal-path" pathLength="1000" d="M6 166C40 166 56 150 84 150C112 150 126 170 156 170C186 170 202 152 226 152L240 152L254 84L272 213L288 142L302 152C322 152 336 138 358 138C380 138 394 158 418 158C442 158 456 144 478 144C500 144 514 160 534 160H554"/>
          <linearGradient id="pulse-stroke" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#6d9bea"/><stop offset=".55" stop-color="#a8c8ff"/><stop offset="1" stop-color="#6fd0d6"/></linearGradient>
          <radialGradient id="signal-glow"><stop offset="0" stop-color="#a9ccff" stop-opacity=".22"/><stop offset=".6" stop-color="#a9ccff" stop-opacity=".08"/><stop offset="1" stop-color="#a9ccff" stop-opacity="0"/></radialGradient>
          <linearGradient id="signal-fade" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#000"/><stop offset=".07" stop-color="#fff"/><stop offset=".93" stop-color="#fff"/><stop offset="1" stop-color="#000"/></linearGradient>
          <mask id="signal-mask"><rect width="560" height="280" fill="url(#signal-fade)"/></mask>
        </defs>
        <ellipse cx="254" cy="114" rx="132" ry="61" fill="url(#signal-glow)"/>
        <g mask="url(#signal-mask)">
          <path class="signal-echo" d="M6 192C40 192 62 174 98 174C134 174 154 196 190 196C220 196 238 180 262 180C286 180 302 198 328 198C354 198 372 180 400 180C428 180 446 196 472 196C498 196 516 182 540 182H554"/>
          <use href="#signal-path" class="signal-line"/>
          <use href="#signal-path" class="signal-energy"/>
          <use href="#signal-path" class="signal-orb"/>
          <circle class="signal-node-ring" cx="254" cy="84" r="9"/><circle class="signal-node-core" cx="254" cy="84" r="3.4"/>
        </g>
    </svg>
    <p class="login-foot">仅限授权管理员访问</p>
  </aside>
  <div class="login-main">
    <form id="login-form" class="login-form">
      <h1 id="login-title">管理员登录</h1>
      <p class="login-hint">输入管理员密码继续。</p>
      <label class="field" for="password">管理员密码<input id="password" class="input" type="password" autocomplete="current-password" required maxlength="256" aria-describedby="login-hint login-error"></label>
      <p id="login-error" class="login-error" role="alert" hidden></p>
      <button id="login-button" class="btn primary" type="submit">登录</button>
      <p id="login-hint" class="login-help">连续输错会暂时限制登录。</p>
    </form>
  </div>
</main>
<div id="app-shell" class="app" hidden>
<aside class="sidebar">
<div class="side-brand"><span class="mark"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12h4l2-5 4 10 2-5h6"/></svg></span><div><strong>ClickPulse</strong><span>排行榜管理台</span></div></div>
<nav class="nav" aria-label="主导航"><span class="nav-group" aria-hidden="true">工作台</span>
<button id="nav-overview" type="button" aria-current="page"><svg class="nav-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="M6.5 12h3l1.5-4 2 8 1.5-4h3"/></svg>概览</button>
<button id="nav-members" type="button"><svg class="nav-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3"/><path d="M3 19v-1a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v1m1-14a3 3 0 0 1 0 6m5 8v-1a4 4 0 0 0-3-3.9"/></svg>成员数据</button>
<button id="nav-invitations" type="button"><svg class="nav-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16a1 1 0 0 1 1 1v3a2 2 0 0 0 0 4v3a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-3a2 2 0 0 0 0-4V7a1 1 0 0 1 1-1Zm10 2.5v1m0 2v1m0 2v1"/></svg>邀请码</button>
<button id="nav-honors" type="button"><svg class="nav-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3h8v6a4 4 0 0 1-8 0V3Zm0 2H4v2a4 4 0 0 0 4 4m8-6h4v2a4 4 0 0 1-4 4m-4 2v5m-4 3h8m-6-3h4v3"/></svg>称号规则</button>
</nav>
<div class="side-foot"><button id="logout" class="btn side-logout" type="button"><svg class="nav-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M10 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5m5-12 4 4-4 4m4-4H8"/></svg>安全退出</button></div>
</aside>
<div class="main"><header class="topbar"><div class="tb-title"><h1 id="page-title">概览</h1><p id="page-sub"></p></div><button id="refresh" class="btn" type="button">刷新</button></header>
<div class="content">
<section id="view-overview" class="view">
<div id="overview-kpis" class="kpis"></div>
<div class="grid-2 overview-grid">
<section class="panel area-chart"><div class="panel-head"><div><h2>活动趋势</h2><p id="chart-note">每日键盘与鼠标次数，柱体按占比分段</p></div><div id="chart-mode" class="chart-mode" role="group" aria-label="趋势图类型"><button type="button" value="bars" aria-pressed="true">柱状图</button><button type="button" value="lines" aria-pressed="false">折线图</button></div></div><div class="chart-controls"><div id="overview-range"></div><div class="legend"><span><i class="k"></i>键盘</span><span><i class="m"></i>鼠标</span></div></div><div id="chart" class="chart"></div></section>
<section class="panel area-sync"><div class="panel-head"><div><h2>上传状态</h2><p>近 7 天每天有多少成员上传（零交互也计入）</p></div></div><div id="sync-strip" class="sync-strip"></div><p id="sync-facts" class="sync-facts"></p><div id="sync-missing" class="sync-disclosure" inert><div class="sync-clip"><div class="sync-missing" aria-live="polite"><div class="sync-missing-head"><div><h3 id="sync-missing-title">缺少记录</h3><p id="sync-missing-note"></p></div><button id="sync-missing-close" class="btn sm" type="button">收起</button></div><div class="table-wrap recent-table"><table><thead><tr><th>成员</th><th class="num">记录天数</th><th>最后一次记录</th><th>最后同步</th></tr></thead><tbody id="sync-missing-list"></tbody></table><p id="sync-missing-empty" class="empty" hidden></p></div></div></div></div></section>
<section class="panel area-recent"><div class="panel-head"><div><h2>最近同步的成员</h2><p>按最近一次上传时间排序</p></div></div><div class="table-wrap recent-table"><table><thead><tr><th>成员</th><th class="num">今日</th><th>最后同步</th></tr></thead><tbody id="recent-members"></tbody></table><div id="recent-empty" class="empty" hidden>还没有成员同步数据。</div></div></section>
</div>
</section>
<section id="view-members" class="view" hidden>
<section class="panel"><div class="panel-head"><div><h2>成员</h2><p>按最近同步时间排序。修复数据前先确认成员 ID。</p></div><form id="member-search" class="search" role="search"><input id="member-query" class="input" type="search" maxlength="64" placeholder="搜索昵称或成员 ID" aria-label="搜索昵称或成员 ID"><button class="btn" type="submit">搜索</button></form></div>
<div class="table-wrap"><table class="members-table"><thead><tr><th>成员</th><th class="num">今日</th><th class="num">本周</th><th class="num">总计</th><th class="num">设备</th><th>最后同步</th><th></th></tr></thead><tbody id="member-list"></tbody></table></div>
<div id="member-empty" class="empty" hidden>没有匹配的成员。</div>
<div class="pager"><span id="pager-summary">共 0 位成员</span><div class="pager-controls"><span class="select-wrap pager-size"><select id="member-page-size" aria-label="每页数量"><option value="10">10 条</option><option value="20" selected>20 条</option><option value="50">50 条</option><option value="100">100 条</option></select></span><button id="page-prev" class="btn sm" type="button">上一页</button><span id="pager-pages">第 1 / 1 页</span><button id="page-next" class="btn sm" type="button">下一页</button></div></div>
</section>
</section>
<section id="view-invitations" class="view" hidden>
<div class="kpis"><div class="kpi"><span>可用邀请码</span><strong id="summary-active">0</strong><small>未过期且还有名额</small></div><div class="kpi"><span>当前加入人数</span><strong id="summary-members">0</strong><small>正在占用名额的成员</small></div><div class="kpi"><span>剩余可用名额</span><strong id="summary-slots">0</strong><small>还能继续发放的席位</small></div></div>
<div class="grid-2 invitation-grid">
<section class="panel"><div class="panel-head"><div><h2>生成邀请码</h2><p>按使用人数和有效期创建加入凭证。</p></div></div><form id="generate-form" class="form-grid"><label class="field">可加入人数<input id="max-uses" class="input" type="number" min="1" max="1000" value="1" required><small>成员退出后会自动释放名额</small></label><label class="field">有效期<span class="select-wrap"><select id="valid-days"><option value="1">1 天</option><option value="3">3 天</option><option value="7">7 天</option><option value="14">14 天</option><option value="30" selected>30 天</option><option value="60">60 天</option><option value="90">90 天</option><option value="180">180 天</option><option value="365">1 年</option><option value="1095">3 年</option><option value="permanent">永久有效</option></select></span><small>到期后不能再用，已加入的成员不受影响</small></label><label class="field">生成数量<input id="count" class="input" type="number" min="1" max="20" value="1" required></label><button id="generate-button" class="btn primary" type="submit">生成邀请码</button></form><div id="generated" class="generated" hidden><div class="generated-head"><strong>新邀请码</strong><span>仅本次显示</span></div><div id="code-list" class="code-list"></div><button id="copy-all" type="button" class="btn sm">复制全部</button></div></section>
<section class="panel ledger"><div class="panel-head"><div><h2>邀请码台账</h2><p>“当前加入”是正在占用名额的成员数。</p></div></div><div class="table-wrap"><table><thead><tr><th>创建时间</th><th>加入 / 容量</th><th class="num">剩余</th><th>有效至</th><th>状态</th><th></th></tr></thead><tbody id="invitation-list"></tbody></table><div id="empty" class="empty" hidden>还没有邀请码，先创建一个。</div></div></section>
</div>
</section>
<section id="view-honors" class="view" hidden>
<section class="panel honor-panel">
<div class="panel-head"><div><h2>称号与活动量区间</h2><p>每档包含起点，直到下一档起点之前；第一档固定从 0 开始且不能删除，最后一档没有上限。</p><p class="honor-note">只调区间不影响翻译；改动称号文字后，该称号会按原样显示，不再随界面语言翻译。保存后桌面端刷新排行榜即生效，历史榜单也按新规则显示。</p></div><label class="honor-period">榜单<span class="select-wrap"><select id="honor-period"><option value="today">日榜</option><option value="week">周榜</option></select></span></label></div>
<div id="honor-editor" hidden><form id="honor-form" novalidate><fieldset id="honor-fields">
<div class="table-wrap" tabindex="0" role="region" aria-label="称号区间表格，可横向滚动"><table class="honor-table"><thead><tr><th scope="col">起始次数</th><th scope="col">生效区间（次）</th><th scope="col">称号</th><th scope="col">操作</th></tr></thead><tbody id="honor-rows"></tbody></table></div>
<div class="actions-row honor-actions"><button id="honor-add" class="btn" type="button">添加档位</button><button id="honor-reset" class="btn" type="button">恢复内置称号</button><button id="honor-save" class="btn primary" type="submit">保存规则</button><button id="honor-discard" class="btn" type="button" hidden>放弃修改</button></div>
</fieldset></form></div><p id="honor-status" class="hint" role="status"></p>
</section></section>
<section id="view-member" hidden>
<div class="detail-head">
<button id="member-back" class="crumb" type="button">← 成员数据</button>
<div class="detail-identity"><span id="detail-avatar" class="avatar" aria-hidden="true">·</span><div class="detail-name-block"><h1 id="detail-name">成员</h1><div class="meta-row"><span id="detail-role" class="pill role">成员</span><span id="detail-visibility" class="pill">资料公开</span><span id="detail-uid" class="mono"></span></div></div><div class="detail-actions"><button id="detail-codes-quick" class="btn" type="button">恢复码</button><button id="detail-merge-quick" class="btn" type="button">合并账号</button></div></div>
</div>
<div class="tabs" role="tablist" aria-label="成员详情"><button type="button" role="tab" data-tab="info" aria-selected="true" id="detail-tab-info" aria-controls="detail-panel-info">基本信息</button><button type="button" role="tab" data-tab="days" aria-selected="false" id="detail-tab-days" aria-controls="detail-panel-days" tabindex="-1">每日记录<span class="count" id="tab-days-count">0</span></button><button type="button" role="tab" data-tab="security" aria-selected="false" id="detail-tab-security" aria-controls="detail-panel-security" tabindex="-1">设备与安全<span class="count" id="tab-devices-count">0</span></button><button type="button" role="tab" data-tab="merge" aria-selected="false" id="detail-tab-merge" aria-controls="detail-panel-merge" tabindex="-1">账号合并</button></div>
<div data-panel="info" id="detail-panel-info" role="tabpanel" aria-labelledby="detail-tab-info"><div id="detail-stats" class="stat-row"></div>
<div class="detail-stack">
<section class="panel"><div class="panel-head"><div><h3>活动趋势</h3><p>每日键盘与鼠标次数，按时间从左到右</p></div><div class="panel-tools"><div id="detail-range"></div><div class="legend"><span><i class="k"></i>键盘</span><span><i class="m"></i>鼠标</span></div></div></div><div id="detail-trend" class="trend"></div><div id="detail-trend-axis" class="trend-axis"></div><div id="detail-trend-foot" class="trend-foot"></div></section>
<div class="grid-2 detail-split">
<section class="panel"><div class="panel-head"><div><h3>账号信息</h3><p>数据以成员客户端上传为准</p></div></div><dl id="detail-info" class="facts"></dl></section>
<section class="panel"><div class="panel-head"><div><h3>已登录设备</h3><p>按最近使用时间列出，最多 3 台</p></div><button id="detail-devices-more" class="btn sm" type="button">全部</button></div><ul id="detail-devices-quick" class="devlist"></ul></section>
</div>
</div></div>
<div data-panel="days" id="detail-panel-days" role="tabpanel" aria-labelledby="detail-tab-days" hidden><section class="panel"><div class="panel-head"><div><h3>每日记录（近 <span id="detail-days-count">30</span> 天）</h3><p id="days-mode" class="mode-note">只读浏览。需要修复数据时点「进入编辑」。</p></div><button id="days-edit-toggle" class="btn" type="button">进入编辑</button></div><div class="table-wrap"><table><thead><tr><th>日期</th><th>键/鼠</th><th class="num">键盘</th><th class="num">鼠标</th><th></th></tr></thead><tbody id="detail-days"></tbody><tfoot><tr><td>近 <span id="days-foot-count">0</span> 天合计</td><td></td><td class="num" id="days-total-keyboard">—</td><td class="num" id="days-total-mouse">—</td><td></td></tr></tfoot></table></div></section></div>
<div data-panel="security" id="detail-panel-security" role="tabpanel" aria-labelledby="detail-tab-security" hidden><section class="panel"><div class="panel-head"><div><h3>设备</h3><p>已登录设备，可远程下线。</p></div></div><div class="table-wrap"><table><thead><tr><th>设备</th><th>首次登录</th><th>最近使用</th><th></th></tr></thead><tbody id="detail-devices"></tbody></table></div></section>
<section class="panel" style="margin-top:16px"><div class="panel-head"><div><h3>恢复码</h3><p>重新生成会立即作废旧码。请把新码转交给成员，已登录的设备可继续使用。</p></div><button id="detail-codes" class="btn" type="button">重新生成恢复码</button></div><div id="detail-codes-out" class="generated" hidden><div class="generated-head"><strong>新恢复码</strong><span>仅本次显示</span></div><div id="detail-code-list" class="code-list"></div></div></section></div>
<div data-panel="merge" id="detail-panel-merge" role="tabpanel" aria-labelledby="detail-tab-merge" hidden><section id="merge-box" class="merge-box"><div class="merge-head"><h3><span id="merge-title">合并账号</span></h3><span class="merge-flag">不可撤销</span></div>
<ol class="steps" aria-label="合并步骤"><li id="step-1" class="on">选择来源</li><li id="step-2">核对变化</li><li id="step-3">确认执行</li></ol>
<div class="merge-roles"><div><span>目标账号（保留）</span><strong id="merge-target-name"></strong><code id="merge-target-id"></code></div><div><span>来源账号（并入后删除）</span><span class="select-wrap"><select id="merge-source" aria-label="来源账号"></select></span><code id="merge-source-id"></code></div></div>
<div class="actions-row"><button id="merge-preview-button" class="btn" type="button">下一步：预览合并结果</button></div>
<div id="merge-review" hidden>
<ul class="impact"><li>同一天的记录取较大值，其他日期原样并入目标账号。</li><li>来源账号将被删除，它的设备记录一并移除，占用的邀请码名额退回。</li><li>来源账号会在所有设备上退出登录，需用目标账号的恢复码重新登录；没有可用恢复码时，先到「设备与安全」重新生成。</li><li><strong>此操作不可撤销。</strong></li></ul>
<div id="merge-preview-wrap" class="table-wrap" hidden><table><thead><tr><th>日期</th><th class="num">来源</th><th class="num">目标</th><th class="num">合并后</th></tr></thead><tbody id="merge-preview-body"></tbody></table></div><p id="merge-note" class="hint" hidden></p>
<label class="field">输入来源账号昵称以确认<input id="merge-confirm" class="input" type="text" maxlength="96" autocomplete="off"></label><div class="actions-row"><button id="merge-run" class="btn danger" type="button" disabled>执行合并并删除对方账号</button><button id="merge-cancel" class="btn" type="button">返回重选</button></div></div></section></div>
</section>
</div></div></div>
<p id="message" class="toast" role="status" hidden></p>
<div id="revoke-dialog" class="modal" hidden><section class="modal-card" role="dialog" aria-modal="true" aria-labelledby="revoke-title" aria-describedby="revoke-description"><div class="modal-top"><h2 id="revoke-title">停用邀请码？</h2><button id="revoke-close" class="btn ghost icon" aria-label="关闭">×</button></div><p id="revoke-description">停用后将不能再使用剩余名额，已经加入的成员不会受到影响。</p><div class="modal-actions"><button id="revoke-cancel" class="btn" type="button">取消</button><button id="revoke-confirm" class="btn danger" type="button">确认停用</button></div></section></div>
<script src="/admin/app.js" defer></script></body></html>`;