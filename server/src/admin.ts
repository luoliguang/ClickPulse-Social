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
const formatFull=value=>value?new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(value)):'—';
const formatShort=value=>value?new Intl.DateTimeFormat('zh-CN',{month:'2-digit',day:'2-digit'}).format(new Date(value)):'—';
const roleLabels={developer:'开发者',designer:'设计师',product_manager:'产品经理',operations:'运营',marketing:'市场/营销',data:'数据/分析',engineer:'工程师',researcher:'科研/学术',teacher:'教师/教育',writer:'写作者/内容创作者',student:'学生',office:'行政/文员',finance:'财务/金融',sales:'销售',hr:'人力资源',customer_support:'客服',legal:'法务',medical:'医疗/健康',freelancer:'自由职业',other:'其他'};
const roleLabel=role=>roleLabels[role]||'其他';
const compact=new Intl.NumberFormat('zh-CN',{notation:'compact',maximumFractionDigits:1});
const formatCompact=value=>value?compact.format(value):'0';
const formatDay=value=>{if(!value)return '—';const parts=String(value).split('-');return parts.length===3?parts[1]+'-'+parts[2]:String(value);};
const showLogin=()=>{$('login').hidden=false;$('app-shell').hidden=true;$('drawer').hidden=true;$('revoke-dialog').hidden=true;$('password').focus();};
const showDashboard=()=>{$('login').hidden=true;$('app-shell').hidden=false;};
const handleError=error=>{if(error.status===401)showLogin();else toast(error.message,true);};

const views={overview:['概览','排行榜整体数据与最近同步情况'],members:['成员数据','查看、修复与合并成员的上传数据'],invitations:['邀请码','生成邀请码并跟踪名额占用']};
let view='overview';
function showView(name){
  view=name;
  for(const key of Object.keys(views)){
    $('view-'+key).hidden=key!==name;
    const button=$('nav-'+key);
    if(key===name)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current');
  }
  $('page-title').textContent=views[name][0];$('page-sub').textContent=views[name][1];
  $('refresh').textContent='刷新中…';$('refresh').disabled=true;
  const done=()=>{$('refresh').textContent='刷新';$('refresh').disabled=false;};
  const task=name==='overview'?loadOverview():name==='members'?loadMembers():loadInvitations();
  task.then(done,done);
}

/* ---------------- overview ---------------- */
function statCard(label,value,hint){const card=document.createElement('div');card.className='kpi';const name=document.createElement('span');name.textContent=label;const number=document.createElement('strong');number.textContent=value;card.append(name,number);if(hint){const small=document.createElement('small');small.textContent=hint;card.append(small);}return card;}
async function loadOverview(){
  try{
    const data=await api('/admin/api/overview');
    const cards=$('overview-kpis');cards.replaceChildren(
      statCard('成员总数',formatCount(data.members),'今日活跃 '+formatCount(data.active_today)+' 位'),
      statCard('今日交互次数',formatCount(data.today_keyboard+data.today_mouse),'键 '+formatCount(data.today_keyboard)+' · 鼠 '+formatCount(data.today_mouse)),
      statCard('本周交互次数',formatCount(data.week_keyboard+data.week_mouse),formatDay(data.week.start)+' 起算'),
      statCard('累计交互次数',formatCount(data.all_keyboard+data.all_mouse),'键 '+formatCount(data.all_keyboard)+' · 鼠 '+formatCount(data.all_mouse)),
      statCard('可用邀请码',formatCount(data.invitations.active)+' 张','剩余 '+formatCount(data.invitations.remaining_slots)+' 个名额')
    );
    renderChart(data.days);
    const recent=await api('/admin/api/members?limit=6');
    const body=$('recent-members');body.replaceChildren();
    for(const member of recent.members){
      const row=document.createElement('tr');
      const name=document.createElement('td');const strong=document.createElement('strong');strong.textContent=member.nickname;name.append(strong);
      const today=document.createElement('td');today.className='num';today.textContent=formatCount(member.today_keyboard+member.today_mouse);
      const seen=document.createElement('td');seen.textContent=member.last_seen_at?formatShort(member.last_seen_at)+' '+new Intl.DateTimeFormat('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(member.last_seen_at)):'未同步';
      row.append(name,today,seen);body.append(row);
    }
    $('recent-empty').hidden=recent.members.length!==0;
  }catch(error){handleError(error);}
}
function renderChart(days){
  const box=$('chart');box.replaceChildren();
  const plot=document.createElement('div');plot.className='chart-plot';box.append(plot);
  const peak=Math.max(1,...days.map(day=>day.keyboard+day.mouse));
  for(const day of days){
    const col=document.createElement('div');col.className='col';
    const bar=document.createElement('div');bar.className='bar';
    const total=day.keyboard+day.mouse;
    bar.style.height=(total/peak*100)+'%';
    bar.title=day.day+' · 键 '+formatCount(day.keyboard)+' · 鼠 '+formatCount(day.mouse);
    const value=document.createElement('span');value.className='chart-value';value.textContent=formatCompact(total);
    const label=document.createElement('span');label.className='lab';label.textContent=formatDay(day.day);
    bar.append(value);col.append(bar,label);plot.append(col);
  }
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
    const expires=document.createElement('td');expires.dataset.label='有效至';expires.textContent=formatFull(item.expires_at);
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
function openRevoke(id,trigger){revokeId=id;revokeFocus=trigger;$('revoke-dialog').hidden=false;$('app-shell').inert=true;$('revoke-confirm').focus();}
function closeRevoke(){revokeId=null;$('revoke-dialog').hidden=true;$('app-shell').inert=false;if(revokeFocus)revokeFocus.focus();}
async function revoke(){if(!revokeId)return;const id=revokeId,button=$('revoke-confirm');button.disabled=true;try{await api('/admin/api/invitations/'+encodeURIComponent(id),{method:'DELETE'});closeRevoke();toast('邀请码已停用');await loadInvitations();}catch(error){toast(error.message,true);}finally{button.disabled=false;}}

/* ---------------- members ---------------- */
let memberPage=1,memberPageSize=20,memberQuery='';
let memberData={members:[],total:0,pages:1,page:1,page_size:20};
let mergeCandidates=[],detailData=null,detailTrigger=null,mergeSource=null,mergeSourceName='';
function numCell(label,keyboard,mouse){
  const cell=document.createElement('td');cell.dataset.label=label;cell.className='num';
  const total=document.createElement('span');total.className='strong-num';total.textContent=formatCount(keyboard+mouse);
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
    const strong=document.createElement('strong');strong.textContent=member.nickname;
    const id=document.createElement('span');id.className='member-id';id.textContent=member.id;
    name.append(strong,id);
    const devices=document.createElement('td');devices.dataset.label='设备';devices.className='num';devices.textContent=String(member.devices);
    const seen=document.createElement('td');seen.dataset.label='最后同步';seen.textContent=member.last_seen_at?formatFull(member.last_seen_at):'未同步';
    const action=document.createElement('td');action.className='row-action';
    const open=document.createElement('button');open.type='button';open.className='btn sm';open.textContent='查看';
    open.addEventListener('click',()=>openMember(member.id,open));
    action.append(open);
    row.append(name,numCell('今日',member.today_keyboard,member.today_mouse),numCell('本周',member.week_keyboard,member.week_mouse),numCell('总计',member.total_keyboard,member.total_mouse),devices,seen,action);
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
async function openMember(id,trigger){
  try{
    const [detail,candidates]=await Promise.all([api('/admin/api/members/'+encodeURIComponent(id)),api('/admin/api/members?limit=200')]);
    detailData=detail;detailTrigger=trigger;mergeCandidates=candidates.members;
    $('drawer').hidden=false;$('app-shell').inert=true;
    renderDetail();showTab('info');$('drawer').querySelector('.drawer-panel').focus({preventScroll:true});
  }catch(error){handleError(error);}
}
function closeDetail(){
  $('drawer').hidden=true;$('app-shell').inert=false;detailData=null;mergeCandidates=[];
  $('detail-code-list').replaceChildren();$('detail-codes-out').hidden=true;closeMerge();
  const destination=detailTrigger?.isConnected?detailTrigger:$('member-query');
  destination.focus({preventScroll:true});detailTrigger=null;
}
let editing=false;
function setEditing(on){
  editing=on;const panel=document.querySelector('[data-panel="days"]');
  panel.classList.toggle('editing',on);
  $('days-edit-toggle').textContent=on?'退出编辑':'进入编辑';
  $('days-mode').textContent=on?'编辑中：改动保存后立即影响公开排行榜，无法撤销；保存需二次确认。':'只读浏览。需要修复数据时点「进入编辑」。';
  $('days-mode').classList.toggle('warn',on);
  for(const input of panel.querySelectorAll('.day-input'))input.readOnly=!on;
  for(const button of panel.querySelectorAll('.save-day'))button.hidden=!on;
}
function syncSource(){$('merge-source-id').textContent=$('merge-source').value||'';}
function showTab(name){
  for(const tab of document.querySelectorAll('[data-tab]'))tab.setAttribute('aria-selected',String(tab.dataset.tab===name));
  for(const panel of document.querySelectorAll('[data-panel]'))panel.hidden=panel.dataset.panel!==name;
  if(name!=='days'&&editing)setEditing(false);
}
function renderDetail(){
  const member=detailData.member,data=detailData;
  closeMerge();
  $('detail-name').textContent=member.nickname;
  const lastSeen=data.devices.map(item=>item.last_seen_at).filter(Boolean).sort().pop()||null;
  $('detail-meta').textContent='ID '+member.id;
  const info=$('detail-info');info.replaceChildren();
  for(const [k,v] of [['成员 ID',member.id],['角色',roleLabel(member.role)],['资料可见性',member.activity_visible?'公开':'隐藏'],['剩余恢复码',member.recovery_codes+' 个'],['加入时间',formatFull(member.created_at)],['最近活动',formatFull(lastSeen)]]){const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=k;dd.textContent=v;if(k==='成员 ID')dd.className='mono';info.append(dt,dd);}
  const stats=$('detail-stats');stats.replaceChildren();
  const statRow=[['累计键盘',formatCount(data.total.keyboard)],['累计鼠标',formatCount(data.total.mouse)],['记录天数',formatCount(data.total.stats_days)],['最早记录',data.total.first_day||'—']];
  for(const [label,value] of statRow){const node=document.createElement('div');node.className='stat';const name=document.createElement('span');name.textContent=label;const number=document.createElement('strong');number.textContent=value;node.append(name,number);stats.append(node);}
  $('detail-days-count').textContent=String(data.days.length);
  $('detail-codes-out').hidden=true;
  const days=$('detail-days');days.replaceChildren();
  if(!data.days.length){const row=document.createElement('tr'),cell=document.createElement('td');cell.colSpan=4;cell.className='empty';cell.textContent='这段时间没有已上传的每日数据。';row.append(cell);days.append(row);}
  for(const day of data.days){
    const row=document.createElement('tr');
    const date=document.createElement('td');date.dataset.label='日期';
    const dateValue=document.createElement('span');dateValue.className='day-date';dateValue.textContent=day.day;
    const dateStamp=document.createElement('span');dateStamp.className='day-stamp';dateStamp.textContent=formatShort(day.updated_at)+' 更新';date.append(dateValue,dateStamp);
    const keyboardCell=document.createElement('td');keyboardCell.dataset.label='键盘';keyboardCell.className='num';
    const keyboard=document.createElement('input');keyboard.type='number';keyboard.className='input day-input';keyboard.min='0';keyboard.max='5000000';keyboard.value=String(day.keyboard);keyboard.setAttribute('aria-label',day.day+' 键盘');keyboardCell.append(keyboard);
    const mouseCell=document.createElement('td');mouseCell.dataset.label='鼠标';mouseCell.className='num';
    const mouse=document.createElement('input');mouse.type='number';mouse.className='input day-input';mouse.min='0';mouse.max='5000000';mouse.value=String(day.mouse);mouse.setAttribute('aria-label',day.day+' 鼠标');mouseCell.append(mouse);
    const action=document.createElement('td');action.className='row-action';
    const save=document.createElement('button');save.type='button';save.className='btn sm save-day';save.textContent='保存';
    save.addEventListener('click',()=>saveDay(day,keyboard,mouse,save));
    action.append(save);row.append(date,keyboardCell,mouseCell,action);days.append(row);
  }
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
  try{detailData=await api('/admin/api/members/'+encodeURIComponent(detailData.member.id));renderDetail();}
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
$('nav-overview').addEventListener('click',()=>showView('overview'));
$('nav-members').addEventListener('click',()=>showView('members'));
$('nav-invitations').addEventListener('click',()=>showView('invitations'));
$('refresh').addEventListener('click',()=>showView(view));
$('logout').addEventListener('click',async()=>{try{await api('/admin/api/session',{method:'DELETE'});}finally{showLogin();}});
$('login-form').addEventListener('submit',async event=>{event.preventDefault();const button=$('login-button');button.disabled=true;try{await api('/admin/api/session',{method:'POST',body:JSON.stringify({password:$('password').value})});$('password').value='';showDashboard();showView('overview');}catch(error){toast(error.message,true);}finally{button.disabled=false;}});
$('generate-form').addEventListener('submit',async event=>{event.preventDefault();const button=$('generate-button');button.disabled=true;button.textContent='生成中…';try{const data=await api('/admin/api/invitations',{method:'POST',body:JSON.stringify({max_uses:Number($('max-uses').value),valid_days:Number($('valid-days').value),count:Number($('count').value)})});showCodes(data.codes);toast('邀请码已生成。原始邀请码只显示这一次，请立即保存。');await loadInvitations();}catch(error){toast(error.message,true);}finally{button.disabled=false;button.textContent='生成邀请码';}});
$('revoke-cancel').addEventListener('click',closeRevoke);
$('revoke-close').addEventListener('click',closeRevoke);
$('revoke-confirm').addEventListener('click',revoke);
$('revoke-dialog').addEventListener('click',event=>{if(event.target===$('revoke-dialog'))closeRevoke();});
$('revoke-dialog').addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();closeRevoke();}if(event.key==='Tab'){const focusable=[$('revoke-close'),$('revoke-cancel'),$('revoke-confirm')],index=focusable.indexOf(document.activeElement);event.preventDefault();focusable[(index+(event.shiftKey?-1:1)+focusable.length)%focusable.length].focus();}});
$('member-search').addEventListener('submit',event=>{event.preventDefault();memberQuery=$('member-query').value.trim();loadMembers(1);});
$('member-page-size').addEventListener('change',event=>{memberPageSize=Number(event.currentTarget.value);loadMembers(1);});
$('page-prev').addEventListener('click',()=>{if(memberPage>1)loadMembers(memberPage-1);});
$('page-next').addEventListener('click',()=>{if(memberPage<memberData.pages)loadMembers(memberPage+1);});
$('detail-close').addEventListener('click',closeDetail);
$('drawer-backdrop').addEventListener('click',closeDetail);
$('detail-codes').addEventListener('click',regenerateCodes);
$('merge-preview-button').addEventListener('click',previewMerge);
$('merge-run').addEventListener('click',runMerge);
$('merge-cancel').addEventListener('click',closeMerge);
$('merge-source').addEventListener('change',closeMerge);
for(const tab of document.querySelectorAll('[data-tab]'))tab.addEventListener('click',()=>showTab(tab.dataset.tab));
$('days-edit-toggle').addEventListener('click',()=>setEditing(!editing));
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&!$('drawer').hidden&&$('revoke-dialog').hidden){closeDetail();}});
showDashboard();showView('overview');
api('/admin/api/overview').catch(handleError);`;

export const ADMIN_HTML = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ClickPulse 管理台</title>
<style>
:root {
  --bg:#f5f7fa; --surface:#fff; --sidebar:#edf1f6; --surface-2:#f5f7fa;
  --line:#dce3ec; --line-2:#e9edf3; --control:#aab9ca;
  --ink:#162337; --ink-2:#33445a; --muted:#55667d;
  --accent:#2459bc; --accent-hover:#174996; --accent-soft:#e2ebfa;
  --ok:#15664f; --ok-soft:#e1f3eb; --warn:#7d520a; --warn-soft:#fbf0d9;
  --danger:#a12738; --danger-hover:#861d2b; --danger-soft:#fbeef0;
  --radius:10px; --control-radius:7px;
  font-family:"Segoe UI","PingFang SC","Microsoft YaHei",system-ui,sans-serif;
  color:var(--ink); background:var(--bg); accent-color:var(--accent);
}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;font-size:14px;line-height:1.5}
button,input,select{font:inherit;color:inherit}
button,select{cursor:pointer}
button:disabled{cursor:default}
[hidden]{display:none!important}
:focus-visible{outline:2px solid var(--accent);outline-offset:3px}
::selection{background:#cdddf8;color:var(--ink)}

.app{display:grid;grid-template-columns:222px minmax(0,1fr);min-height:100vh}
.sidebar{position:sticky;top:0;height:100dvh;display:flex;flex-direction:column;gap:30px;padding:24px 15px 16px;background:var(--sidebar);border-right:1px solid var(--line)}
.side-brand,.login-brand{display:flex;align-items:center;gap:11px}
.side-brand{padding:0 7px}
.mark{display:grid;place-items:center;width:36px;height:36px;border-radius:9px;background:#183562;color:#fff;flex:none}
.mark svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.side-brand strong,.login-brand strong{display:block;font-size:19px;line-height:1.15;font-weight:700;letter-spacing:-.025em}
.side-brand div span,.login-brand div span{display:block;margin-top:4px;color:var(--muted);font-size:12px}
.nav{display:grid;gap:4px}
.nav button{display:flex;align-items:center;gap:11px;min-width:0;min-height:44px;padding:8px 11px;border:1px solid transparent;border-radius:var(--control-radius);background:transparent;color:var(--ink-2);font-size:15px;font-weight:600;text-align:left;white-space:nowrap;transition:background .15s,color .15s}
.nav button svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.65;stroke-linecap:round;stroke-linejoin:round;flex:none}
.nav button:hover,.side-logout:hover{background:#e3e9f2;color:var(--ink)}
.nav button[aria-current=page]{background:var(--accent-soft);border-color:#cadbf5;color:#173e84}
.side-foot{margin-top:auto;padding-top:13px;border-top:1px solid var(--line)}
.btn.side-logout{width:100%;justify-content:flex-start;padding-inline:10px;border-color:transparent;background:transparent;color:var(--ink-2)}
.btn.side-logout:hover{background:#e3e9f2}
.main{min-width:0}
.topbar,.content{width:100%;max-width:1560px;margin-inline:auto;padding-inline:clamp(20px,3vw,44px)}
.topbar{display:flex;align-items:center;justify-content:space-between;gap:14px;padding-top:29px;padding-bottom:22px}
.topbar h1{margin:0;font-size:28px;line-height:1.2;font-weight:700;letter-spacing:-.025em}
.topbar p{margin:6px 0 0;color:var(--muted);font-size:13px}
#refresh{flex:none;min-width:74px}
.content{padding-bottom:42px}
.view{display:grid;gap:20px}
.card,.kpis{min-width:0;background:var(--surface);border:1px solid var(--line);border-radius:var(--radius)}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));overflow:clip}
.kpis-3{grid-template-columns:repeat(3,minmax(0,1fr))}
.kpi{min-width:0;padding:16px 20px 18px;background:var(--surface)}
.kpi+.kpi{border-left:1px solid var(--line)}
.kpi span,.kpi small{display:block;color:var(--muted);font-size:12px}
.kpi span{color:var(--ink-2);font-size:13px;font-weight:600}
.kpi strong{display:block;margin:6px 0 2px;font-size:28px;line-height:1.15;font-weight:650;letter-spacing:-.025em;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.grid-2{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(0,1fr);gap:20px;align-items:start}
.overview-grid{align-items:stretch}
.invitation-grid{grid-template-columns:minmax(225px,.74fr) minmax(0,1.75fr)}
.section-head{display:flex;align-items:center;justify-content:space-between;gap:14px;padding:16px 18px;border-bottom:1px solid var(--line)}
.section-head h2,.section-head h3{margin:0;font-size:16px;line-height:1.35;font-weight:650}
.section-head p{margin:4px 0 0;color:var(--muted);font-size:12px}
.chart{padding:34px 18px 39px}
.chart-plot{position:relative;display:grid;grid-template-columns:repeat(7,minmax(0,1fr));height:192px;border-bottom:1px solid var(--control);background:repeating-linear-gradient(to top,transparent 0,transparent calc(25% - 1px),var(--line-2) calc(25% - 1px),var(--line-2) 25%)}
.chart .col{position:relative;min-width:0}
.chart .bar{position:absolute;bottom:0;left:50%;width:min(56%,48px);transform:translateX(-50%);border-radius:4px 4px 0 0;background:#91aacc}
.chart .col:last-child .bar{background:var(--accent)}
.chart .lab,.chart-value{position:absolute;left:50%;transform:translateX(-50%);color:var(--muted);font-size:12px;white-space:nowrap;font-variant-numeric:tabular-nums}
.chart .lab{top:calc(100% + 8px)}
.chart-value{bottom:calc(100% + 5px);color:var(--ink-2);font-weight:600}
.chart .col:last-child .lab,.chart .col:last-child .chart-value{color:#17488e;font-weight:700}

.table-wrap{overflow:auto;max-width:100%}
table{width:100%;border-collapse:collapse;font-size:13px}
th{background:var(--surface-2);color:var(--muted);font-size:12px;font-weight:650;text-align:left;padding:10px 14px;border-bottom:1px solid var(--line);white-space:nowrap}
td{padding:10px 14px;border-bottom:1px solid var(--line-2);color:var(--ink-2);white-space:nowrap;vertical-align:middle}
tbody tr:hover,tbody tr:focus-within{background:#f6f9fd}
tbody tr:last-child td{border-bottom:0}
td strong{color:var(--ink);font-weight:650}
.table-wrap th.num,.num{text-align:right;font-variant-numeric:tabular-nums}
.strong-num{color:var(--ink);font-weight:650;font-variant-numeric:tabular-nums}
.cell-split,.member-id,.day-stamp{display:block;margin-top:2px;color:var(--muted);font-size:12px}
.member-id{font-family:"Cascadia Mono",Consolas,monospace}
.muted{color:var(--muted)}
.row-action{text-align:right}
.recent-table td:first-child{max-width:18ch;overflow:hidden;text-overflow:ellipsis}
.ledger th,.ledger td{padding-inline:11px}

.btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:38px;padding:6px 13px;border:1px solid var(--control);border-radius:var(--control-radius);background:var(--surface);color:var(--ink-2);font-size:13px;font-weight:650;line-height:1.35;white-space:nowrap;transition:background .15s,border-color .15s,color .15s}
.btn:not(:disabled):hover{border-color:#8ea3bc;background:#edf3fa}
.btn:not(:disabled):active{background:#e3ecf8}
.btn:disabled{border-color:var(--line);background:var(--surface-2);color:#697a91}
.btn.primary{background:var(--accent);border-color:var(--accent);color:#fff}
.btn.primary:not(:disabled):hover,.btn.primary:not(:disabled):active{background:var(--accent-hover);border-color:var(--accent-hover)}
.btn.primary:disabled{background:#e4eaf4;border-color:#e4eaf4;color:#536780}
.btn.ghost,.row-action .btn{border-color:transparent;background:transparent;color:var(--accent)}
.btn.danger{color:#fff;border-color:var(--danger);background:var(--danger)}
.btn.danger:not(:disabled):hover,.btn.danger:not(:disabled):active{background:var(--danger-hover);border-color:var(--danger-hover)}
.btn.danger:disabled{color:#7d4149;border-color:#eac7ce;background:#f8e9eb}
.row-action .btn.danger{color:var(--danger);border-color:transparent;background:transparent}
.row-action .btn.danger:not(:disabled):hover,.row-action .btn.armed{background:var(--danger-soft);border-color:#e4b9c0;color:var(--danger)}
.btn.sm{min-height:34px;padding-inline:9px}
.btn.icon{width:38px;padding:0;font-size:22px;font-weight:400;line-height:1}
.btn svg{width:17px;height:17px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;flex:none}
.save-day{min-width:72px}

.field{display:grid;gap:6px;color:var(--ink-2);font-size:13px;font-weight:650}
.field small{font-weight:400;color:var(--muted);font-size:12px}
.input,.select-wrap select{width:100%;height:42px;padding:0 11px;border:1px solid var(--control);border-radius:var(--control-radius);background:var(--surface);color:var(--ink);font-size:14px;font-weight:400}
.input:hover,.select-wrap select:hover{border-color:#8297b0}
.input:focus,.select-wrap select:focus{border-color:var(--accent);outline:none;box-shadow:0 0 0 3px var(--accent-soft)}
.input::placeholder{color:var(--muted);opacity:1}
.select-wrap{position:relative;display:block;min-width:0}
.select-wrap select{appearance:none;padding-right:34px}
.select-wrap::after{content:"";position:absolute;right:14px;top:50%;width:7px;height:7px;border-right:1.5px solid var(--muted);border-bottom:1.5px solid var(--muted);transform:translateY(-70%) rotate(45deg);pointer-events:none}
@supports (appearance:base-select) and selector(::picker(select)){
  .select-wrap select,.select-wrap select::picker(select){appearance:base-select}
  .select-wrap select{align-items:center;padding-right:13px;gap:10px;text-align:left}
  .select-wrap::after{display:none}
  .select-wrap select::picker-icon{content:"";width:7px;height:7px;margin-left:auto;border-right:1.5px solid var(--muted);border-bottom:1.5px solid var(--muted);transform:rotate(45deg) translateY(-2px)}
  .select-wrap select::picker(select){margin-block:5px;padding:5px;max-height:min(390px,65dvh);border:1px solid var(--control);border-radius:var(--radius);background:var(--surface);color:var(--ink);box-shadow:0 10px 30px #182f4c20}
  .select-wrap option{min-height:36px;padding:7px 9px;border-radius:5px;font-size:14px}
  .select-wrap option:hover,.select-wrap option:focus-visible,.select-wrap option:checked{background:var(--accent-soft);color:#173e84}
  .select-wrap option::checkmark{color:var(--accent)}
}
.search{position:relative;display:flex;align-items:center;gap:8px}
.search svg{position:absolute;left:12px;width:16px;height:16px;fill:none;stroke:var(--muted);stroke-width:1.8;pointer-events:none}
.search .input{width:210px;padding-left:35px}
.search .btn{min-height:42px}
.form-grid{display:grid;gap:15px;padding:18px}
.form-grid .primary,.login-form .primary{min-height:44px}
.pager{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:12px 14px;border-top:1px solid var(--line);font-size:12px;color:var(--muted)}
.pager-controls{display:flex;align-items:center;gap:7px}
.pager-size{width:82px}
.pager-size select{height:34px;font-size:13px}
.pill{display:inline-flex;align-items:center;padding:3px 8px;border-radius:5px;font-size:12px;font-weight:650}
.pill.active{background:var(--ok-soft);color:var(--ok)}
.pill.full{background:var(--warn-soft);color:var(--warn)}
.pill.expired{background:var(--surface-2);color:var(--muted)}
.pill.revoked{background:var(--danger-soft);color:var(--danger)}
.empty{padding:28px 15px;text-align:center;color:var(--muted);font-size:13px}
.generated{margin:0 18px 18px;padding:13px;border:1px solid var(--line);border-radius:var(--control-radius);background:var(--surface-2)}
.generated-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:9px}
.generated-head strong,.generated-head span{font-size:12px}
.generated-head span{color:var(--warn);font-weight:650}
.code-list{display:grid;gap:6px}
.code-row{display:flex;align-items:center;gap:8px}
.code-row code{flex:1;min-width:0;overflow-wrap:anywhere;color:#163d70;font:600 13px/1.5 "Cascadia Mono","SFMono-Regular",Consolas,monospace}
#copy-all{margin-top:10px}
.hint{margin:6px 0 0;color:var(--muted);font-size:12px;line-height:1.65}
.hint.warn{color:var(--warn);font-weight:650}
.tag{margin-left:6px;padding:1px 6px;border-radius:5px;background:var(--warn-soft);color:var(--warn);font-size:12px;font-weight:650}
.toast{position:fixed;z-index:40;bottom:20px;right:20px;max-width:min(420px,calc(100% - 32px));margin:0;padding:12px 16px;border-radius:var(--control-radius);background:#183562;color:#fff;box-shadow:0 8px 24px #16233736;font-size:14px}
.toast.error{background:var(--danger)}
.login{width:min(420px,calc(100% - 32px));margin:14vh auto;padding:27px;background:var(--surface);border:1px solid var(--line);border-radius:var(--radius)}
.login-brand{margin-bottom:24px}
.login-form{display:grid;gap:15px}

.drawer{position:fixed;inset:0;z-index:30;display:grid;grid-template-columns:minmax(0,1fr) min(100%,610px)}
.drawer-backdrop,.modal{background:#16233780}
.drawer-panel{min-width:0;min-height:0;display:flex;flex-direction:column;background:var(--surface);border-left:1px solid var(--line);box-shadow:-12px 0 44px #16233722}
.drawer-panel:focus{outline:none}
.drawer-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding:18px 22px;border-bottom:1px solid var(--line)}
.drawer-head h2{margin:0;font-size:22px;line-height:1.3;overflow-wrap:anywhere}
.detail-meta{margin:6px 0 0;color:var(--muted);font-size:12px;line-height:1.65;overflow-wrap:anywhere}
.drawer-body{overflow:auto;padding:18px 22px 30px;display:grid;grid-template-columns:minmax(0,1fr);gap:20px;align-content:start}
.drawer-body>*{min-width:0}
.stat-row{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:1px;background:var(--line);border:1px solid var(--line);border-radius:var(--control-radius);overflow:clip}
.stat{min-width:0;background:var(--surface-2);padding:10px}
.stat span{display:block;font-size:12px;color:var(--muted)}
.stat strong{display:block;margin-top:3px;font-size:16px;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.block h3{margin:0 0 7px;font-size:15px}
.block .table-wrap{border:1px solid var(--line);border-radius:var(--control-radius)}
.block .hint+.table-wrap{margin-top:9px}
.recovery-block{border:1px solid var(--line);border-radius:var(--control-radius)}
.recovery-block .section-head{padding:12px;border:0}
.recovery-block h3{margin:0}
.recovery-block .generated{margin:0 12px 12px}
.day-input{width:94px;height:36px;text-align:right;font-variant-numeric:tabular-nums;appearance:textfield}
.day-input::-webkit-inner-spin-button,.day-input::-webkit-outer-spin-button{appearance:none;margin:0}
.day-date{display:block;font-variant-numeric:tabular-nums}
.merge-box{padding:14px;border:1px solid var(--danger-soft);border-radius:var(--radius);background:var(--danger-soft)}
.merge-box h3{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
.merge-flag{padding:2px 6px;border-radius:4px;background:var(--danger-soft);color:var(--danger);font-size:12px;font-weight:650}
.merge-box .field{margin-top:12px}
.actions-row{display:flex;gap:8px;flex-wrap:wrap}
.modal{position:fixed;inset:0;z-index:35;display:grid;place-items:center;padding:16px}
.modal-card{width:min(420px,100%);padding:19px;border-radius:var(--radius);background:var(--surface);box-shadow:0 12px 50px #16233738}
.modal-top,.modal-actions{display:flex;align-items:center;gap:12px}
.modal-top{justify-content:space-between}
.modal-actions{justify-content:flex-end}
.modal-card h2{margin:0;font-size:19px}
.modal-card p{margin:8px 0 16px;color:var(--muted);font-size:14px}
.modal-actions .btn{min-width:82px}

@media(max-width:1140px){
  .invitation-grid{grid-template-columns:minmax(0,1fr)}
  .invitation-grid .form-grid{grid-template-columns:repeat(3,minmax(0,1fr));align-items:start}
  .invitation-grid .primary{grid-column:1/-1;justify-self:start}
  .kpi{padding-inline:15px}
  .kpi strong{font-size:25px}
}
@media(max-width:1020px){
  .overview-grid{grid-template-columns:minmax(0,1fr)}
}
@media(max-width:880px){
  .app{grid-template-columns:minmax(0,1fr)}
  .sidebar{position:static;height:auto;display:grid;grid-template-columns:1fr auto;align-items:center;gap:8px;padding:10px 16px 9px;border-right:0;border-bottom:1px solid var(--line)}
  .side-brand{padding:0}
  .side-brand strong{font-size:17px}
  .side-brand div span{display:none}
  .side-brand .mark{width:32px;height:32px}
  .side-foot{grid-area:1/2;margin:0;padding:0;border:0}
  .nav{grid-column:1/-1;grid-template-columns:repeat(3,minmax(0,1fr))}
  .nav button{justify-content:center}
  .topbar,.content{padding-inline:18px}
  .drawer{grid-template-columns:minmax(0,1fr)}
  .drawer-backdrop{display:none}
  .drawer-panel{border-left:0}
}
@media(max-width:700px){
  .topbar{padding-top:18px;padding-bottom:17px}
  .topbar h1{font-size:24px}
  .topbar p{font-size:12px}
  .view,.grid-2{gap:14px}
  .kpis:not(.kpis-3){grid-template-columns:repeat(2,minmax(0,1fr))}
  .kpis:not(.kpis-3)>.kpi:nth-child(3){border-left:0}
  .kpis:not(.kpis-3)>.kpi:nth-child(n+3){border-top:1px solid var(--line)}
  .section-head{flex-wrap:wrap;padding:13px 14px}
  .search{width:100%}
  .search .input{flex:1;width:auto;min-width:0}
  .search .btn{flex:none}
  .table-wrap:not(.recent-table) table,.table-wrap:not(.recent-table) tbody,.table-wrap:not(.recent-table) td{display:block}
  .table-wrap:not(.recent-table) thead{display:none}
  .table-wrap:not(.recent-table) tr{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px 14px;padding:12px 14px;border-top:1px solid var(--line)}
  .table-wrap:not(.recent-table) tr:first-child{border-top:0}
  .table-wrap:not(.recent-table) td{padding:0;border:0;white-space:normal;overflow-wrap:anywhere}
  .table-wrap:not(.recent-table) td[data-label]::before{content:attr(data-label);display:block;color:var(--muted);font-size:12px;margin-bottom:3px}
  .table-wrap:not(.recent-table) .row-action{grid-column:2;text-align:right;align-self:end}
  .table-wrap:not(.recent-table) .num{text-align:left}
  .table-wrap:not(.recent-table) .empty{grid-column:1/-1;text-align:left}
  .table-wrap:not(.recent-table) .row-action .btn{min-width:62px;background:var(--surface-2);border-color:var(--line)}
  .chart{padding:31px 14px 36px}
  .chart-plot{height:143px}
  .drawer-body{padding:14px 16px 24px}
  .drawer-head{padding:14px 16px}
  .drawer-body .table-wrap td:first-child{grid-column:1/-1}
  .drawer-body .day-input{width:100%;height:42px}
  .btn,.btn.sm,.pager-size select{min-height:44px}
  .input,.select-wrap select{height:44px;font-size:16px}
  .pager-size select{font-size:13px}
  .btn.icon{min-width:44px}
}
@media(max-width:520px){
  .topbar,.content{padding-inline:12px}
  .kpi{padding:12px 10px 14px}
  .kpi strong{font-size:23px}
  .kpis-3 .kpi span{font-size:12px}
  .nav button{gap:6px;padding-inline:4px;font-size:14px}
  .nav button svg{width:16px;height:16px}
  .recent-table td,.recent-table th{padding-inline:9px}
  .stat-row{grid-template-columns:repeat(2,minmax(0,1fr))}
  .invitation-grid .form-grid{grid-template-columns:minmax(0,1fr);padding:14px}
  .invitation-grid .primary{justify-self:stretch}
}
@media(max-width:350px){
  .pager-controls{gap:4px}
  .pager-controls .btn{padding-inline:6px}
  .pager-size{width:73px}
  .chart{padding-inline:8px}
  .chart .lab,.chart-value{font-size:11px}
}
.tabs{display:flex;gap:2px;border-bottom:1px solid var(--line);margin:-4px 0 4px;overflow-x:auto}
.tabs button{border:0;border-bottom:2px solid transparent;background:none;padding:10px 12px;color:var(--muted);font-weight:600;white-space:nowrap}
.tabs button[aria-selected=true]{color:var(--accent);border-bottom-color:var(--accent)}
.info-list{display:grid;grid-template-columns:110px minmax(0,1fr);gap:0;margin:0;border:1px solid var(--line);border-radius:var(--control-radius)}
.info-list dt,.info-list dd{margin:0;padding:10px 12px;border-bottom:1px solid var(--line-2)}
.info-list dt{color:var(--muted)}
.mono,.merge-roles code{font-family:"Cascadia Mono",Consolas,monospace;font-size:12px;overflow-wrap:anywhere}
.mode-note{margin:6px 0 10px;color:var(--muted);font-size:12px}.mode-note.warn{color:var(--warn);font-weight:650}
[data-panel=days]:not(.editing) .day-input{border-color:transparent;background:transparent;padding-inline:0}
.steps{display:flex;gap:8px;list-style:none;margin:10px 0;padding:0;font-size:12px;color:var(--muted)}
.steps li{padding:3px 8px;border-radius:99px;border:1px solid var(--line)}
.steps li.on{background:var(--accent-soft);color:var(--accent);border-color:var(--accent);font-weight:650}.steps li.done{color:var(--ok)}
.merge-roles{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.merge-roles>div{padding:10px;border:1px solid var(--line);border-radius:var(--control-radius);display:grid;gap:4px;align-content:start;min-width:0}
.merge-roles span{font-size:12px;color:var(--muted)}
.impact{margin:12px 0;padding-left:18px;color:var(--ink-2);font-size:13px;line-height:1.7}
.member-id{overflow-wrap:anywhere;max-width:300px}
@media(max-width:520px){.merge-roles{grid-template-columns:1fr}.info-list{grid-template-columns:90px minmax(0,1fr)}}
@media(prefers-color-scheme:dark){:root{--bg:#0f1620;--surface:#17212e;--sidebar:#121a25;--surface-2:#1c2837;--line:#2a3a4d;--line-2:#223040;--control:#46586e;--ink:#e6edf6;--ink-2:#c4d0de;--muted:#9bacc0;--accent:#7aa7f0;--accent-hover:#9bbcf5;--accent-soft:#1f3556;--ok:#5fcaa0;--ok-soft:#173a30;--warn:#e8b95e;--warn-soft:#3a2d12;--danger:#f08796;--danger-hover:#f4a3ae;--danger-soft:#3a1e24}.merge-box{background:var(--danger-soft);border-color:#6b2f3a}}
@media(prefers-reduced-motion:reduce){*{transition:none!important}}
</style></head>
<body>
<main id="login" class="login" hidden><div class="login-brand"><span class="mark"><svg viewBox="0 0 24 24"><path d="M3 12h4l2-5 4 10 2-5h6"/></svg></span><div><strong>ClickPulse 管理台</strong><span>排行榜成员与邀请码管理</span></div></div><form id="login-form" class="login-form"><label class="field">管理员密码<input id="password" class="input" type="password" autocomplete="current-password" required maxlength="256"></label><button id="login-button" class="btn primary" type="submit">进入管理台</button></form></main>
<div id="app-shell" class="app" hidden>
<aside class="sidebar"><div class="side-brand"><span class="mark"><svg viewBox="0 0 24 24"><path d="M3 12h4l2-5 4 10 2-5h6"/></svg></span><div><strong>ClickPulse</strong><span>排行榜管理台</span></div></div><nav class="nav" aria-label="主导航"><button id="nav-overview" type="button" aria-current="page"><svg viewBox="0 0 24 24"><path d="M4 13h6V4H4zM14 20h6v-9h-6zM4 20h6v-4H4zM14 8h6V4h-6z"/></svg>概览</button><button id="nav-members" type="button"><svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.2"/><path d="M3.5 19c.6-3 2.9-4.6 5.5-4.6S14 16 14.6 19"/><path d="M16 7h5M18.5 4.5v5"/></svg>成员数据</button><button id="nav-invitations" type="button"><svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="12" rx="2.5"/><path d="M8 12h8"/></svg>邀请码</button></nav><div class="side-foot"><button id="logout" class="btn side-logout" type="button"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 17l5-5-5-5"/><path d="M20 12H9"/><path d="M12 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h6"/></svg>安全退出</button></div></aside>
<div class="main"><header class="topbar"><div><h1 id="page-title">概览</h1><p id="page-sub"></p></div><button id="refresh" class="btn" type="button">刷新</button></header>
<div class="content">
<section id="view-overview" class="view">
<div id="overview-kpis" class="kpis"></div>
<div class="grid-2 overview-grid">
<section class="card"><div class="section-head"><div><h2>最近 7 天活动</h2><p>每日键盘与鼠标次数合计</p></div></div><div id="chart" class="chart"></div></section>
<section class="card"><div class="section-head"><div><h2>最近同步的成员</h2><p>按最近一次上传时间排序</p></div></div><div class="table-wrap recent-table"><table><thead><tr><th>成员</th><th class="num">今日</th><th>最后同步</th></tr></thead><tbody id="recent-members"></tbody></table><div id="recent-empty" class="empty" hidden>还没有成员同步数据。</div></div></section>
</div>
</section>
<section id="view-members" class="view" hidden>
<section class="card"><div class="section-head"><div><h2>成员</h2><p>按最近同步时间排序。修复数据前先确认成员 ID，避免改错账号。</p></div><form id="member-search" class="search" role="search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M16.4 16.4 21 21"/></svg><input id="member-query" class="input" type="search" maxlength="64" placeholder="搜索昵称" aria-label="搜索昵称"><button class="btn" type="submit">搜索</button></form></div>
<div class="table-wrap"><table><thead><tr><th>成员</th><th class="num">今日</th><th class="num">本周</th><th class="num">总计</th><th class="num">设备</th><th>最后同步</th><th></th></tr></thead><tbody id="member-list"></tbody></table></div>
<div id="member-empty" class="empty" hidden>没有匹配的成员。</div>
<div class="pager"><span id="pager-summary">共 0 位成员</span><div class="pager-controls"><span class="select-wrap pager-size"><select id="member-page-size" aria-label="每页数量"><option value="10">10 条</option><option value="20" selected>20 条</option><option value="50">50 条</option><option value="100">100 条</option></select></span><button id="page-prev" class="btn sm" type="button">上一页</button><span id="pager-pages">第 1 / 1 页</span><button id="page-next" class="btn sm" type="button">下一页</button></div></div>
</section>
</section>
<section id="view-invitations" class="view" hidden>
<div class="kpis kpis-3"><div class="kpi"><span>可使用的邀请码</span><strong id="summary-active">0</strong></div><div class="kpi"><span>当前加入人数</span><strong id="summary-members">0</strong></div><div class="kpi"><span>剩余可用名额</span><strong id="summary-slots">0</strong></div></div>
<div class="grid-2 invitation-grid">
<section class="card"><div class="section-head"><div><h2>生成邀请码</h2><p>按使用人数和有效期创建加入凭证。</p></div></div><form id="generate-form" class="form-grid"><label class="field">可加入人数<input id="max-uses" class="input" type="number" min="1" max="1000" value="1" required><small>成员退出后会自动释放名额</small></label><label class="field">有效天数<span class="select-wrap"><select id="valid-days"><option value="1">1 天</option><option value="3">3 天</option><option value="7">7 天</option><option value="14">14 天</option><option value="30" selected>30 天</option><option value="60">60 天</option><option value="90">90 天</option><option value="180">180 天</option><option value="365">1 年</option><option value="1095">3 年</option></select></span><small>到期后不能再用，已加入的成员不受影响</small></label><label class="field">生成数量<input id="count" class="input" type="number" min="1" max="20" value="1" required></label><button id="generate-button" class="btn primary" type="submit">生成邀请码</button></form><div id="generated" class="generated" hidden><div class="generated-head"><strong>新邀请码</strong><span>仅本次显示</span></div><div id="code-list" class="code-list"></div><button id="copy-all" type="button" class="btn sm">复制全部</button></div></section>
<section class="card ledger"><div class="section-head"><div><h2>邀请码台账</h2><p>“当前加入”是正在占用名额的成员数。</p></div></div><div class="table-wrap"><table><thead><tr><th>创建时间</th><th>加入 / 容量</th><th class="num">剩余</th><th>有效至</th><th>状态</th><th></th></tr></thead><tbody id="invitation-list"></tbody></table><div id="empty" class="empty" hidden>还没有邀请码，先创建一个。</div></div></section>
</div>
</section>
</div></div></div>
<p id="message" class="toast" role="status" hidden></p>
<div id="drawer" class="drawer" hidden><div id="drawer-backdrop" class="drawer-backdrop"></div><aside class="drawer-panel" role="dialog" tabindex="-1" aria-modal="true" aria-labelledby="detail-name"><div class="drawer-head"><div><h2 id="detail-name">成员</h2><p id="detail-meta" class="detail-meta"></p></div><button id="detail-close" class="btn ghost icon" type="button" aria-label="关闭">×</button></div><div class="drawer-body">
<div class="tabs" role="tablist" aria-label="成员详情"><button type="button" role="tab" data-tab="info" aria-selected="true">基本信息</button><button type="button" role="tab" data-tab="days" aria-selected="false">每日记录</button><button type="button" role="tab" data-tab="security" aria-selected="false">设备与安全</button><button type="button" role="tab" data-tab="merge" aria-selected="false">账号合并</button></div><div data-panel="info"><div id="detail-stats" class="stat-row"></div>
<dl id="detail-info" class="info-list"></dl></div><div data-panel="days" hidden><section class="block"><div class="section-head"><h3>每日记录（近 <span id="detail-days-count">30</span> 天）</h3><button id="days-edit-toggle" class="btn" type="button">进入编辑</button></div><p id="days-mode" class="mode-note">只读浏览。需要修复数据时点「进入编辑」。</p><p class="hint">保存后立即影响公开排行榜，且无法撤销。数值是当天的按键/点击次数，取 0 到 5000000 的整数。</p><div class="table-wrap"><table><thead><tr><th>日期</th><th class="num">键盘</th><th class="num">鼠标</th><th></th></tr></thead><tbody id="detail-days"></tbody></table></div></section>
</div><div data-panel="security" hidden><section class="block"><h3>设备</h3><div class="table-wrap"><table><thead><tr><th>设备</th><th>首次登录</th><th>最近使用</th><th></th></tr></thead><tbody id="detail-devices"></tbody></table></div></section>
<section class="block recovery-block"><div class="section-head"><div><h3>恢复码</h3><p class="hint">重新生成会立即作废旧码。请把新码转交给成员，已登录的设备可继续使用。</p></div><button id="detail-codes" class="btn" type="button">重新生成恢复码</button></div>
<div id="detail-codes-out" class="generated" hidden><div class="generated-head"><strong>新恢复码</strong><span>仅本次显示</span></div><div id="detail-code-list" class="code-list"></div></div></section>
</div><div data-panel="merge" hidden><section id="merge-box" class="block merge-box"><div class="section-head"><h3><span id="merge-title">合并账号</span></h3><span class="merge-flag">不可撤销</span></div>
<ol class="steps" aria-label="合并步骤"><li id="step-1" class="on">选择来源</li><li id="step-2">核对变化</li><li id="step-3">确认执行</li></ol>
<div class="merge-roles"><div><span>目标账号（保留）</span><strong id="merge-target-name"></strong><code id="merge-target-id"></code></div><div><span>来源账号（并入后删除）</span><span class="select-wrap"><select id="merge-source" aria-label="来源账号"></select></span><code id="merge-source-id"></code></div></div>
<div class="actions-row" style="margin-top:12px"><button id="merge-preview-button" class="btn" type="button">下一步：预览合并结果</button></div>
<div id="merge-review" hidden>
<ul class="impact"><li>同一天的记录取较大值，其他日期原样并入目标账号。</li><li>来源账号将被删除，它的设备记录一并移除，占用的邀请码名额退回。</li><li>来源账号会在所有设备上退出登录，需用目标账号的恢复码重新登录；没有可用恢复码时，先到「设备与安全」重新生成。</li><li><strong>此操作不可撤销。</strong></li></ul>
<div id="merge-preview-wrap" class="table-wrap" hidden><table><thead><tr><th>日期</th><th class="num">来源</th><th class="num">目标</th><th class="num">合并后</th></tr></thead><tbody id="merge-preview-body"></tbody></table></div><p id="merge-note" class="hint" hidden></p>
<label class="field" style="margin-top:12px">输入来源账号昵称以确认<input id="merge-confirm" class="input" type="text" maxlength="96" autocomplete="off"></label><div class="actions-row" style="margin-top:12px"><button id="merge-run" class="btn danger" type="button" disabled>执行合并并删除对方账号</button><button id="merge-cancel" class="btn" type="button">返回重选</button></div></div></section></div></div></aside></div>
<div id="revoke-dialog" class="modal" hidden><section class="modal-card" role="dialog" aria-modal="true" aria-labelledby="revoke-title" aria-describedby="revoke-description"><div class="modal-top"><h2 id="revoke-title">停用邀请码？</h2><button id="revoke-close" class="btn ghost icon" aria-label="关闭">×</button></div><p id="revoke-description">停用后将不能再使用剩余名额，已经加入的成员不会受到影响。</p><div class="modal-actions"><button id="revoke-cancel" class="btn" type="button">取消</button><button id="revoke-confirm" class="btn danger" type="button">确认停用</button></div></section></div>
<script src="/admin/app.js" defer></script></body></html>`;
