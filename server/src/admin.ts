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
const message=(text,error=false)=>{const node=$('message');node.textContent=text||'';node.className=error?'message error':'message';node.hidden=!text;};
const showLogin=()=>{$('login').hidden=false;$('dashboard').hidden=true;$('password').focus();};
const showDashboard=()=>{$('login').hidden=true;$('dashboard').hidden=false;};
const formatDate=value=>value?new Intl.DateTimeFormat('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(value)):'永久';
const invitationStatus=item=>item.revoked_at?['已停用','revoked']:item.expired?['已过期','expired']:item.remaining===0?['已满','full']:['可使用','active'];
function renderSummary(rows){
  const active=rows.filter(item=>invitationStatus(item)[1]==='active');
  $('summary-active').textContent=String(active.length);
  $('summary-members').textContent=String(rows.reduce((sum,item)=>sum+item.uses,0));
  $('summary-slots').textContent=String(active.reduce((sum,item)=>sum+item.remaining,0));
}
function render(rows){
  renderSummary(rows);const body=$('invitation-list');body.replaceChildren();
  $('empty').hidden=rows.length!==0;
  for(const item of rows){
    const [status,statusClass]=invitationStatus(item),row=document.createElement('tr');
    const created=document.createElement('td');created.dataset.label='创建';created.textContent=formatDate(item.created_at);
    const occupancy=document.createElement('td');occupancy.dataset.label='当前加入';
    const count=document.createElement('strong');count.className='occupancy';count.textContent=String(item.uses);
    const capacity=document.createElement('span');capacity.textContent=' / '+item.max_uses;occupancy.append(count,capacity);
    const remaining=document.createElement('td');remaining.dataset.label='剩余';remaining.textContent=String(item.remaining);
    const expires=document.createElement('td');expires.dataset.label='有效至';expires.textContent=formatDate(item.expires_at);
    const state=document.createElement('td');state.dataset.label='状态';const chip=document.createElement('span');chip.className='status '+statusClass;chip.textContent=status;state.append(chip);
    const action=document.createElement('td');action.className='row-action';
    if(statusClass==='active'){const button=document.createElement('button');button.type='button';button.className='quiet-button danger';button.textContent='停用';button.addEventListener('click',()=>openRevoke(item.id,button));action.append(button);}
    row.append(created,occupancy,remaining,expires,state,action);body.append(row);
  }
}
function renderCodeRows(list,codes){list.replaceChildren();for(const value of codes){const row=document.createElement('div'),code=document.createElement('code'),copy=document.createElement('button');row.className='code-row';code.textContent=value;copy.type='button';copy.className='copy-one';copy.textContent='复制';copy.addEventListener('click',async()=>{await navigator.clipboard.writeText(value);copy.textContent='已复制';setTimeout(()=>copy.textContent='复制',1200);});row.append(code,copy);list.append(row);}}
function showCodes(codes){
  renderCodeRows($('code-list'),codes);
  $('generated').hidden=false;$('copy-all').onclick=async()=>{await navigator.clipboard.writeText(codes.join('\n'));message('已复制全部邀请码');};
}
async function load(){try{const data=await api('/admin/api/invitations');showDashboard();render(data.invitations);message('');}catch(error){if(error.status===401)showLogin();else message(error.message,true);}}
let revokeId=null,revokeFocus=null;
function openRevoke(id,trigger){revokeId=id;revokeFocus=trigger;$('revoke-dialog').hidden=false;$('dashboard').inert=true;$('revoke-confirm').focus();}
function closeRevoke(){revokeId=null;$('revoke-dialog').hidden=true;$('dashboard').inert=false;revokeFocus?.focus();}
async function revoke(){if(!revokeId)return;const id=revokeId,button=$('revoke-confirm');button.disabled=true;try{await api('/admin/api/invitations/'+encodeURIComponent(id),{method:'DELETE'});closeRevoke();message('邀请码已停用');await load();}catch(error){message(error.message,true);}finally{button.disabled=false;}}
$('revoke-cancel').addEventListener('click',closeRevoke);$('revoke-close').addEventListener('click',closeRevoke);$('revoke-confirm').addEventListener('click',revoke);
$('revoke-dialog').addEventListener('click',event=>{if(event.target===$('revoke-dialog'))closeRevoke();});
$('revoke-dialog').addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();closeRevoke();}if(event.key==='Tab'){const focusable=[$('revoke-close'),$('revoke-cancel'),$('revoke-confirm')],index=focusable.indexOf(document.activeElement);event.preventDefault();focusable[(index+(event.shiftKey?-1:1)+focusable.length)%focusable.length].focus();}});
$('login-form').addEventListener('submit',async event=>{event.preventDefault();const button=$('login-button');button.disabled=true;try{await api('/admin/api/session',{method:'POST',body:JSON.stringify({password:$('password').value})});$('password').value='';await load();}catch(error){message(error.message,true);}finally{button.disabled=false;}});
$('generate-form').addEventListener('submit',async event=>{event.preventDefault();const button=$('generate-button');button.disabled=true;button.textContent='生成中…';try{const data=await api('/admin/api/invitations',{method:'POST',body:JSON.stringify({max_uses:Number($('max-uses').value),valid_days:Number($('valid-days').value),count:Number($('count').value)})});showCodes(data.codes);message('邀请码已生成。原始邀请码只显示这一次，请立即保存。');await load();}catch(error){message(error.message,true);}finally{button.disabled=false;button.textContent='生成邀请码';}});
$('logout').addEventListener('click',async()=>{try{await api('/admin/api/session',{method:'DELETE'});}finally{showLogin();}});
const formatCount=value=>new Intl.NumberFormat('zh-CN').format(value);
const formatFull=value=>value?new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(value)):'—';
let members=[],detailData=null,mergeSource=null,mergeSourceName='';
function showView(name){
  const isMembers=name==='members';
  $('invitations-view').hidden=isMembers;$('members-view').hidden=!isMembers;
  $('tab-invitations').setAttribute('aria-pressed',String(!isMembers));$('tab-members').setAttribute('aria-pressed',String(isMembers));
  if(isMembers)loadMembers();
}
$('tab-invitations').addEventListener('click',()=>showView('invitations'));
$('tab-members').addEventListener('click',()=>showView('members'));
$('member-search').addEventListener('submit',event=>{event.preventDefault();loadMembers();});
async function loadMembers(){
  try{
    const query=$('member-query').value.trim();
    const data=await api('/admin/api/members?limit=100'+(query?'&query='+encodeURIComponent(query):''));
    members=data.members;renderMembers();
  }catch(error){if(error.status===401)showLogin();else message(error.message,true);}
}
function renderMembers(){
  const body=$('member-list');body.replaceChildren();
  $('member-empty').hidden=members.length!==0;
  for(const member of members){
    const row=document.createElement('tr');
    const name=document.createElement('td');name.dataset.label='昵称';
    const strong=document.createElement('strong');strong.textContent=member.nickname;
    const id=document.createElement('span');id.className='member-id';id.textContent=member.id.slice(0,8);
    name.append(strong,document.createElement('br'),id);
    const today=document.createElement('td');today.dataset.label='今日';today.textContent=formatCount(member.today_keyboard+member.today_mouse);today.title='键盘 '+member.today_keyboard+' · 鼠标 '+member.today_mouse;
    const week=document.createElement('td');week.dataset.label='本周';week.textContent=formatCount(member.week_keyboard+member.week_mouse);week.title='键盘 '+member.week_keyboard+' · 鼠标 '+member.week_mouse;
    const devices=document.createElement('td');devices.dataset.label='设备';devices.textContent=String(member.devices);
    const seen=document.createElement('td');seen.dataset.label='最后同步';seen.textContent=formatFull(member.last_seen_at);
    const action=document.createElement('td');action.className='row-action';
    const open=document.createElement('button');open.type='button';open.className='quiet-button';open.textContent='查看';
    open.addEventListener('click',()=>openMember(member.id));
    action.append(open);row.append(name,today,week,devices,seen,action);body.append(row);
  }
}
async function openMember(id){
  try{
    detailData=await api('/admin/api/members/'+encodeURIComponent(id));
    $('member-detail').hidden=false;renderDetail();
    $('member-detail').scrollIntoView({block:'start',behavior:'smooth'});
  }catch(error){if(error.status===401)showLogin();else message(error.message,true);}
}
function closeDetail(){$('member-detail').hidden=true;detailData=null;$('detail-code-list').replaceChildren();$('detail-codes-out').hidden=true;}
function renderDetail(){
  const member=detailData.member,data=detailData;
  closeMerge();
  $('detail-name').textContent=member.nickname;
  const lastSeen=data.devices.map(item=>item.last_seen_at).filter(Boolean).sort().pop()||null;
  $('detail-meta').textContent='ID '+member.id+' · 角色 '+(member.role||'—')+' · 资料'+(member.activity_visible?'公开':'隐藏')+' · 恢复码 '+member.recovery_codes+' 个 · 加入 '+formatFull(member.created_at)+' · 最近活动 '+formatFull(lastSeen);
  $('detail-days-count').textContent=String(data.days.length);
  $('detail-codes-out').hidden=true;
  const days=$('detail-days');days.replaceChildren();
  if(!data.days.length){const row=document.createElement('tr'),cell=document.createElement('td');cell.colSpan=5;cell.textContent='这段时间没有已上传的每日数据。';row.append(cell);days.append(row);}
  for(const day of data.days){
    const row=document.createElement('tr');
    const date=document.createElement('td');date.dataset.label='日期';date.textContent=day.day;
    const keyboardCell=document.createElement('td');keyboardCell.dataset.label='键盘';
    const keyboard=document.createElement('input');keyboard.type='number';keyboard.className='day-input';keyboard.min='0';keyboard.max='5000000';keyboard.value=String(day.keyboard);keyboard.setAttribute('aria-label',day.day+' 键盘');keyboardCell.append(keyboard);
    const mouseCell=document.createElement('td');mouseCell.dataset.label='鼠标';
    const mouse=document.createElement('input');mouse.type='number';mouse.className='day-input';mouse.min='0';mouse.max='5000000';mouse.value=String(day.mouse);mouse.setAttribute('aria-label',day.day+' 鼠标');mouseCell.append(mouse);
    const updated=document.createElement('td');updated.dataset.label='更新于';updated.textContent=formatFull(day.updated_at);
    const action=document.createElement('td');action.className='row-action';
    const save=document.createElement('button');save.type='button';save.className='quiet-button';save.textContent='保存';
    save.addEventListener('click',()=>saveDay(day.day,keyboard,mouse,save));
    action.append(save);row.append(date,keyboardCell,mouseCell,updated,action);days.append(row);
  }
  const devices=$('detail-devices');devices.replaceChildren();
  if(!data.devices.length){const row=document.createElement('tr'),cell=document.createElement('td');cell.colSpan=4;cell.textContent='没有已登录的设备。';row.append(cell);devices.append(row);}
  for(const device of data.devices){
    const row=document.createElement('tr');
    const name=document.createElement('td');name.dataset.label='设备';name.textContent=device.name||'未命名设备';
    const created=document.createElement('td');created.dataset.label='首次登录';created.textContent=formatFull(device.created_at);
    const seen=document.createElement('td');seen.dataset.label='最近使用';seen.textContent=formatFull(device.last_seen_at);
    const action=document.createElement('td');action.className='row-action';
    const revoke=document.createElement('button');revoke.type='button';revoke.className='quiet-button danger';revoke.textContent='下线';
    revoke.addEventListener('click',()=>{
      if(revoke.dataset.armed!=='1'){revoke.dataset.armed='1';revoke.textContent='确认下线';setTimeout(()=>{if(revoke.dataset.armed==='1'){revoke.dataset.armed='';revoke.textContent='下线';}},4000);return;}
      revoke.dataset.armed='';dropDevice(device.id,revoke);
    });
    action.append(revoke);row.append(name,created,seen,action);devices.append(row);
  }
  const target=$('merge-source');target.replaceChildren();
  for(const member of members){if(member.id===data.member.id)continue;const option=document.createElement('option');option.value=member.id;option.textContent=member.nickname+' · '+member.id.slice(0,8);target.append(option);}
  $('merge-box').hidden=target.options.length===0;
}
async function saveDay(date,keyboard,mouse,button){
  const keyboardValue=Number(keyboard.value),mouseValue=Number(mouse.value);
  const valid=value=>Number.isInteger(value)&&value>=0&&value<=5000000;
  if(!valid(keyboardValue)||!valid(mouseValue)){message(date+' 必须是 0 到 5000000 之间的整数',true);return;}
  button.disabled=true;
  try{
    await api('/admin/api/members/'+encodeURIComponent(detailData.member.id)+'/days/'+date,{method:'PUT',body:JSON.stringify({keyboard:keyboardValue,mouse:mouseValue})});
    message(detailData.member.nickname+' · '+date+' 已保存，排行榜已更新。');await refreshDetail();await loadMembers();
  }catch(error){message(error.message,true);}
  finally{button.disabled=false;}
}
async function dropDevice(id,button){
  button.disabled=true;
  try{
    await api('/admin/api/members/'+encodeURIComponent(detailData.member.id)+'/devices/'+encodeURIComponent(id),{method:'DELETE'});
    message('设备已下线。');await refreshDetail();await loadMembers();
  }catch(error){message(error.message,true);}
  finally{button.disabled=false;}
}
async function refreshDetail(){
  if(!detailData)return;
  try{detailData=await api('/admin/api/members/'+encodeURIComponent(detailData.member.id));renderDetail();}
  catch(error){message(error.message,true);}
}
$('detail-close').addEventListener('click',closeDetail);
const recoveryLabel='重新生成恢复码';
$('detail-codes').addEventListener('click',async event=>{
  const button=event.currentTarget,id=detailData.member.id;
  if(button.dataset.armed!=='1'){
    button.dataset.armed='1';button.textContent='确认：旧码将全部失效';
    setTimeout(()=>{if(button.dataset.armed==='1'){button.dataset.armed='';button.textContent=recoveryLabel;}},4000);
    return;
  }
  button.dataset.armed='';button.textContent=recoveryLabel;button.disabled=true;
  try{
    const data=await api('/admin/api/members/'+encodeURIComponent(id)+'/recovery-codes',{method:'POST'});
    renderCodeRows($('detail-code-list'),data.recovery_codes);$('detail-codes-out').hidden=false;
    message('恢复码已重新生成，旧码全部失效。');await refreshDetail();
  }catch(error){message(error.message,true);}
  finally{button.disabled=false;}
});
function dayCell(label,keyboard,mouse){const cell=document.createElement('td');cell.dataset.label=label;const total=document.createElement('span');total.textContent=formatCount(keyboard+mouse);const split=document.createElement('span');split.className='merge-split';split.textContent='键 '+formatCount(keyboard)+' · 鼠 '+formatCount(mouse);cell.append(total,split);return cell;}
function closeMerge(){$('merge-preview-wrap').hidden=true;$('merge-note').hidden=true;$('merge-confirm').value='';$('merge-run').disabled=true;$('merge-run').textContent='执行合并并删除对方账号';$('merge-title').textContent='合并账号';mergeSource=null;mergeSourceName='';}
$('merge-cancel').addEventListener('click',closeMerge);
$('merge-preview-button').addEventListener('click',async event=>{
  const button=event.currentTarget,source=$('merge-source').value;
  if(!source){message('没有可合并的账号',true);return;}
  button.disabled=true;
  try{
    const data=await api('/admin/api/members/'+encodeURIComponent(detailData.member.id)+'/merge-preview?source_id='+encodeURIComponent(source));
    mergeSource=data.source.id;mergeSourceName=data.source.nickname;
    $('merge-title').textContent='把「'+data.source.nickname+'」并入「'+detailData.member.nickname+'」';
    $('merge-run').textContent='合并并删除「'+data.source.nickname+'」';
    const body=$('merge-preview-body');body.replaceChildren();
    for(const day of data.days){
      const row=document.createElement('tr');
      const date=document.createElement('td');date.dataset.label='日期';date.textContent=day.day;
      if(day.overlap){const flag=document.createElement('span');flag.className='merge-flag';flag.textContent='重叠';date.append(flag);}
      const from=dayCell('对方',day.source_keyboard,day.source_mouse);
      const to=dayCell('当前',day.target_keyboard,day.target_mouse);
      const result=dayCell('合并后',day.result_keyboard,day.result_mouse);
      row.append(date,from,to,result);body.append(row);
    }
    $('merge-preview-wrap').hidden=false;
    const note=$('merge-note');note.hidden=false;
    note.className=data.source_older_days? 'hint merge-warn' : 'hint';
    note.textContent='对方共 '+data.source_totals.days+' 天记录（键盘 '+formatCount(data.source_totals.keyboard)+' · 鼠标 '+formatCount(data.source_totals.mouse)+'）。'+(data.source_older_days?'另有 '+data.source_older_days+' 天超出 31 天窗口，仍会按较大值合并，但这里没有逐日列出。':'以上为全部可合并的日期。');
    $('merge-run').disabled=false;
  }catch(error){message(error.message,true);}
  finally{button.disabled=false;}
});
$('merge-run').addEventListener('click',async event=>{
  const button=event.currentTarget,source=$('merge-source').value,typed=$('merge-confirm').value.trim();
  if(!mergeSource||mergeSource!==source){message('请先预览当前选中账号的合并结果',true);return;}
  if(!typed){message('请输入对方昵称以确认合并',true);return;}
  button.disabled=true;
  const targetName=detailData.member.nickname,sourceName=mergeSourceName||'对方';
  try{
    const data=await api('/admin/api/members/'+encodeURIComponent(detailData.member.id)+'/merge',{method:'POST',body:JSON.stringify({source_id:source,confirm:typed})});
    message('已把「'+sourceName+'」并入「'+targetName+'」，合并 '+data.merged_days+' 天记录，被并入的成员已删除。');
    await loadMembers();await refreshDetail();
  }catch(error){message(error.message,true);button.disabled=false;mergeSource=null;$('merge-preview-wrap').hidden=true;$('merge-note').hidden=true;}
});
load();`;

export const ADMIN_HTML = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ClickPulse 邀请码管理</title>
<style>
:root{font-family:"Segoe UI","PingFang SC","Microsoft YaHei",system-ui,sans-serif;color:#17253a;background:#edf2f8;--navy:#102947;--blue:#2d6cdf;--cyan:#149b96;--line:#dce4ef;--muted:#6d7d91}*{box-sizing:border-box}body{margin:0;min-height:100vh}button,input{font:inherit}button{cursor:pointer}button:focus-visible,input:focus-visible{outline:3px solid #77a7ff;outline-offset:2px}button:disabled{opacity:.55;cursor:default}[hidden]{display:none!important}.shell{width:min(1160px,calc(100% - 32px));margin:28px auto 48px}.masthead{position:relative;overflow:hidden;display:flex;align-items:center;justify-content:space-between;gap:24px;min-height:138px;padding:28px 32px;border-radius:22px;background:var(--navy);color:#fff;box-shadow:0 18px 45px #10294721}.masthead:after{content:"";position:absolute;right:-20px;bottom:25px;width:340px;height:1px;background:#6fd8d1;box-shadow:54px -18px 0 #6fd8d1,-42px -7px 0 #6fd8d1;transform:rotate(-7deg);opacity:.4}.brand{position:relative;z-index:1;display:flex;align-items:center;gap:15px}.brand-mark{display:grid;place-items:center;width:48px;height:48px;border-radius:14px;background:#fff;color:var(--blue);box-shadow:inset 0 0 0 1px #ffffff80}.brand-mark svg{width:27px;height:27px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}.brand h1{margin:0 0 5px;font-size:25px;letter-spacing:-.5px}.brand p{margin:0;color:#bbcadc;font-size:13px}.logout{position:relative;z-index:1;border:1px solid #ffffff33;background:#ffffff0d;color:#e6eef7;border-radius:9px;padding:9px 14px}.logout:hover{background:#ffffff18}.summary{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:1px;margin:0 22px;background:var(--line);border:1px solid var(--line);border-top:0;border-radius:0 0 15px 15px;overflow:hidden}.summary div{background:#fff;padding:17px 20px}.summary span{display:block;color:var(--muted);font-size:12px}.summary strong{display:block;margin-top:5px;font-size:22px;font-variant-numeric:tabular-nums}.workspace{display:grid;grid-template-columns:minmax(280px,350px) minmax(0,1fr);gap:18px;margin-top:22px}.panel{background:#fff;border:1px solid var(--line);border-radius:15px;box-shadow:0 8px 24px #1431520a}.generator{align-self:start;padding:24px}.panel-heading{display:flex;align-items:flex-start;justify-content:space-between;gap:16px}.panel h2{margin:0;font-size:17px;letter-spacing:-.2px}.panel-heading p{margin:7px 0 0;color:var(--muted);font-size:12px;line-height:1.55}.generate-form{display:grid;gap:15px;margin-top:22px}.field{display:grid;gap:7px;color:#4f6177;font-size:12px;font-weight:600}.field small{font-weight:400;color:#8492a3}.field input{width:100%;height:43px;padding:0 12px;border:1px solid #ccd7e5;border-radius:9px;background:#fdfefe;color:#17253a}.field input:focus{border-color:var(--blue)}.primary{height:44px;border:0;border-radius:9px;background:var(--blue);color:#fff;font-weight:650;box-shadow:0 7px 16px #2d6cdf2b;transition:background .16s,transform .14s}.primary:hover{background:#245fc8}.primary:active,.copy-one:active{transform:scale(.98)}.generated{margin-top:22px;padding-top:20px;border-top:1px solid var(--line)}.generated-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:11px}.generated-head strong{font-size:13px}.generated-head span{color:#a56113;font-size:11px}.code-list{display:grid;gap:8px}.code-row{display:flex;align-items:center;gap:8px;padding:9px 9px 9px 12px;border:1px solid #cfdceb;border-radius:9px;background:#f4f8fd}.code-row code{min-width:0;flex:1;overflow-wrap:anywhere;color:#163d70;font:600 12px/1.5 "Cascadia Mono","SFMono-Regular",Consolas,monospace}.copy-one,.copy-all,.quiet-button{border:0;border-radius:7px;background:#e4edfa;color:#285f9f;padding:7px 10px;font-size:12px;font-weight:600}.copy-all{width:100%;margin-top:9px}.ledger{min-width:0;padding:24px}.table-wrap{overflow:auto;margin-top:18px;border:1px solid var(--line);border-radius:10px}table{width:100%;border-collapse:collapse;font-size:12px;white-space:nowrap}th{padding:11px 13px;background:#f5f8fc;color:#718198;text-align:left;font-weight:600}td{padding:13px;border-top:1px solid #e7edf5;color:#4f6177;font-variant-numeric:tabular-nums}.occupancy{color:#17253a;font-size:14px}.status{display:inline-flex;align-items:center;gap:7px;padding:5px 8px;border-radius:999px;font-size:11px;font-weight:650}.status:before{content:"";width:6px;height:6px;border-radius:50%;background:currentColor}.status.active{background:#e6f6f3;color:#11736e}.status.full{background:#fff3dc;color:#99620d}.status.expired{background:#edf1f6;color:#657487}.status.revoked{background:#fdebec;color:#a63e45}.row-action{text-align:right}.quiet-button{padding:6px 9px}.quiet-button.danger{background:transparent;color:#a5474d}.quiet-button.danger:hover{background:#fdeced}.empty{padding:40px 16px;text-align:center;color:var(--muted);font-size:13px}.message{position:fixed;z-index:20;left:50%;bottom:24px;transform:translateX(-50%);max-width:min(460px,calc(100% - 28px));padding:11px 16px;border-radius:9px;background:#153454;color:#fff;box-shadow:0 12px 30px #10294735;font-size:12px}.message.error{background:#9d343c}.login{width:min(430px,calc(100% - 28px));margin:12vh auto;padding:30px;background:#fff;border:1px solid var(--line);border-radius:18px;box-shadow:0 20px 55px #10294718}.login .brand{color:var(--navy);margin-bottom:24px}.login .brand p{color:var(--muted)}.login-form{display:grid;gap:15px}.modal{position:fixed;inset:0;z-index:30;display:grid;place-items:center;padding:18px;background:#10294780}.modal-card{width:min(400px,100%);padding:23px;border-radius:16px;background:#fff;box-shadow:0 24px 70px #07182f55}.modal-top{display:flex;align-items:center;justify-content:space-between;gap:12px}.modal h2{margin:0;font-size:18px}.modal p{margin:11px 0 18px;color:var(--muted);font-size:13px;line-height:1.65}.icon-button{display:grid;place-items:center;width:30px;height:30px;border:0;border-radius:8px;background:#edf2f7;color:#607087;font-size:20px}.modal-actions{display:flex;justify-content:flex-end;gap:9px}.modal-actions button{min-width:92px;min-height:40px;border:0;border-radius:8px;font-weight:650}.secondary{background:#e9eef5;color:#40536b}.destructive{background:#ad3d45;color:#fff}.destructive:hover{background:#92323a}
@media(max-width:760px){.shell{width:min(100% - 20px,620px);margin:10px auto 30px}.masthead{min-height:122px;padding:23px 20px;border-radius:17px}.masthead:after{display:none}.brand h1{font-size:21px}.summary{margin:0 10px}.summary div{padding:14px 12px}.summary strong{font-size:19px}.workspace{grid-template-columns:1fr;margin-top:14px}.generator,.ledger{padding:19px}.table-wrap{border:0;overflow:visible}table,tbody{display:block}thead{display:none}tr{display:grid;grid-template-columns:1fr 1fr 1fr;gap:11px 14px;padding:14px 0;border-top:1px solid var(--line)}tr:first-child{border-top:0}td{display:grid;gap:4px;padding:0;border:0;white-space:normal}td:before{content:attr(data-label);font-size:10px;color:#8a97a7}.row-action{text-align:left;align-content:end}.status{width:max-content}.masthead .logout{padding:8px 10px}}
@media(max-width:430px){.summary span{font-size:10px}.workspace{gap:12px}.masthead .brand-mark{display:none}.ledger{padding-left:15px;padding-right:15px}.modal-actions{display:grid;grid-template-columns:1fr 1fr}.modal-actions button{width:100%}}
@media(prefers-reduced-motion:reduce){button{transition:none!important}}
.view-tabs{display:flex;gap:6px;margin:18px 22px 0}.view-tab{border:1px solid var(--line);background:#fff;color:#4f6177;border-radius:9px;padding:8px 14px;font-size:13px;font-weight:600}.view-tab[aria-pressed="true"]{background:var(--navy);border-color:var(--navy);color:#fff}.members,.detail{padding:24px}.members{margin-top:18px}.detail{margin-top:18px}.member-search{display:flex;gap:8px}.member-search input{height:38px;padding:0 12px;border:1px solid #ccd7e5;border-radius:9px;background:#fdfefe;color:#17253a;min-width:190px}.member-id{font:11px/1.6 "Cascadia Mono",Consolas,monospace;color:#8a97a7}.detail h3{margin:24px 0 0;font-size:14px}.detail-head{align-self:start}.detail-meta{margin:7px 0 0;color:var(--muted);font-size:12px;line-height:1.7;overflow-wrap:anywhere}.detail-actions{display:flex;gap:9px;flex-wrap:wrap;margin-top:15px}.detail-actions button{min-height:38px;padding:8px 13px;border:0;border-radius:8px;font-size:12px;font-weight:650}.day-input{width:108px;height:34px;padding:0 9px;border:1px solid #ccd7e5;border-radius:8px;background:#fdfefe;color:#17253a;font-variant-numeric:tabular-nums}.hint{margin:10px 0 0;color:var(--muted);font-size:12px;line-height:1.6}.merge-box{margin-top:24px;padding:20px;border:1px solid var(--line);border-radius:12px;background:#f9fbfe}.merge-box h3{margin:0}.field select{width:100%;height:43px;padding:0 10px;border:1px solid #ccd7e5;border-radius:9px;background:#fdfefe;color:#17253a}.field+.field{margin-top:15px}.merge-warn{color:#a56113;font-weight:600}.merge-flag{margin-left:6px;padding:1px 6px;border-radius:999px;background:#fff3dc;color:#99620d;font-size:10px;font-weight:650}.merge-split{display:block;margin-top:3px;color:#8a97a7;font-size:10px}
@media(max-width:760px){.view-tabs{margin:14px 10px 0}.members,.detail{padding:19px}.member-search input{min-width:0;flex:1}.detail-actions button{flex:1;min-width:120px}.merge-box{padding:15px}}
</style></head>
<body><main class="shell"><section id="login" class="login" hidden><div class="brand"><span class="brand-mark"><svg viewBox="0 0 24 24"><path d="M3 12h4l2-5 4 10 2-5h6"/></svg></span><div><h1>ClickPulse</h1><p>邀请码管理</p></div></div><form id="login-form" class="login-form"><label class="field">管理员密码<input id="password" type="password" autocomplete="current-password" required maxlength="256"></label><button id="login-button" class="primary">进入管理台</button></form></section><p id="message" class="message" role="status" hidden></p>
<section id="dashboard" hidden><header class="masthead"><div class="brand"><span class="brand-mark"><svg viewBox="0 0 24 24"><path d="M3 12h4l2-5 4 10 2-5h6"/></svg></span><div><h1>邀请码管理</h1><p>管理排行榜成员的加入凭证</p></div></div><button id="logout" class="logout">安全退出</button></header>
<section class="summary" aria-label="邀请码概览"><div><span>可使用的邀请码</span><strong id="summary-active">0</strong></div><div><span>当前加入人数</span><strong id="summary-members">0</strong></div><div><span>剩余可用名额</span><strong id="summary-slots">0</strong></div></section>
<nav class="view-tabs" aria-label="管理视图"><button id="tab-invitations" class="view-tab" type="button" aria-pressed="true">邀请码</button><button id="tab-members" class="view-tab" type="button" aria-pressed="false">成员数据</button></nav>
<div id="invitations-view"><div class="workspace"><section class="panel generator"><div class="panel-heading"><div><h2>生成邀请码</h2><p>按使用人数和有效期创建加入凭证。</p></div></div><form id="generate-form" class="generate-form"><label class="field">可加入人数<input id="max-uses" type="number" min="1" max="1000" value="1" required><small>成员退出后会自动释放名额</small></label><label class="field">有效天数<input id="valid-days" type="number" min="1" max="3650" value="30" required></label><label class="field">生成数量<input id="count" type="number" min="1" max="20" value="1" required></label><button id="generate-button" class="primary">生成邀请码</button></form><div id="generated" class="generated" hidden><div class="generated-head"><strong>新邀请码</strong><span>仅本次显示</span></div><div id="code-list" class="code-list"></div><button id="copy-all" type="button" class="copy-all">复制全部</button></div></section>
<section class="panel ledger"><div class="panel-heading"><div><h2>邀请码台账</h2><p>“当前加入”是正在占用名额的成员数。</p></div></div><div class="table-wrap"><table><thead><tr><th>创建时间</th><th>当前加入 / 容量</th><th>剩余</th><th>有效至</th><th>状态</th><th></th></tr></thead><tbody id="invitation-list"></tbody></table><div id="empty" class="empty" hidden>还没有邀请码，先从左侧生成一个。</div></div></section></div></div>
<div id="members-view" hidden><section class="panel members"><div class="panel-heading"><div><h2>成员数据</h2><p>按最近同步时间排序。修复数据前先确认成员 ID，避免改错账号。</p></div><form id="member-search" class="member-search"><input id="member-query" type="search" maxlength="64" placeholder="搜索昵称" aria-label="搜索昵称"><button class="quiet-button" type="submit">搜索</button></form></div><div class="table-wrap"><table><thead><tr><th>昵称</th><th>今日</th><th>本周</th><th>设备</th><th>最后同步</th><th></th></tr></thead><tbody id="member-list"></tbody></table><div id="member-empty" class="empty" hidden>没有匹配的成员。</div></div></section>
<section id="member-detail" class="panel detail" hidden><div class="panel-heading"><div class="detail-head"><h2 id="detail-name">成员</h2><p id="detail-meta" class="detail-meta"></p></div><button id="detail-close" class="quiet-button" type="button">关闭</button></div><div class="detail-actions"><button id="detail-codes" class="quiet-button" type="button">重新生成恢复码</button></div><div id="detail-codes-out" class="generated" hidden><div class="generated-head"><strong>新恢复码</strong><span>仅本次显示</span></div><div id="detail-code-list" class="code-list"></div></div><h3>每日数据（近 <span id="detail-days-count">30</span> 天）</h3><p class="hint">保存后立即影响公开排行榜，且无法撤销。数值是当天的按键/点击次数，取 0 到 5000000 的整数。</p><div class="table-wrap"><table><thead><tr><th>日期</th><th>键盘</th><th>鼠标</th><th>更新于</th><th></th></tr></thead><tbody id="detail-days"></tbody></table></div><h3>设备</h3><div class="table-wrap"><table><thead><tr><th>设备</th><th>首次登录</th><th>最近使用</th><th></th></tr></thead><tbody id="detail-devices"></tbody></table></div><div id="merge-box" class="merge-box" hidden><h3 id="merge-title">合并账号</h3><p class="hint">把另一个成员并入当前成员：同一天取较大值，被并入的成员随后删除，它的设备记录会一并移除，用掉的名额会退回。此操作不可撤销。</p><p class="hint">被并入的成员会在所有设备上退出登录，需要用当前成员的恢复码重新登录；如果暂时没有可用的恢复码，先点上方「重新生成恢复码」。</p><label class="field">要并入的账号<select id="merge-source"></select></label><div class="detail-actions"><button id="merge-preview-button" class="quiet-button" type="button">预览合并结果</button></div><div id="merge-preview-wrap" class="table-wrap" hidden><table><thead><tr><th>日期</th><th>对方</th><th>当前</th><th>合并后</th></tr></thead><tbody id="merge-preview-body"></tbody></table></div><p id="merge-note" class="hint" hidden></p><label class="field">输入对方昵称以确认<input id="merge-confirm" type="text" maxlength="96" autocomplete="off"></label><div class="detail-actions"><button id="merge-run" class="destructive" type="button" disabled>执行合并并删除对方账号</button><button id="merge-cancel" class="secondary" type="button">取消</button></div></div></section></div></section></main>
<div id="revoke-dialog" class="modal" hidden><section class="modal-card" role="dialog" aria-modal="true" aria-labelledby="revoke-title" aria-describedby="revoke-description"><div class="modal-top"><h2 id="revoke-title">停用邀请码？</h2><button id="revoke-close" class="icon-button" aria-label="关闭">×</button></div><p id="revoke-description">停用后将不能再使用剩余名额，已经加入的成员不会受到影响。</p><div class="modal-actions"><button id="revoke-cancel" class="secondary">取消</button><button id="revoke-confirm" class="destructive">确认停用</button></div></section></div>
<script src="/admin/app.js" defer></script></body></html>`;
