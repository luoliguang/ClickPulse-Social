'use strict';
const $=id=>document.getElementById(id);
function setSelectableText(node,value){
  value=String(value);
  if(node.textContent===value)return;
  const selection=window.getSelection?.();
  const text=node.firstChild;
  if(text?.nodeType!==3||node.childNodes.length!==1){node.textContent=value;return;}
  if(!selection||selection.isCollapsed||!selection.rangeCount||!selection.setBaseAndExtent||!selection.getRangeAt(0).intersectsNode(node)){text.data=value;return;}
  // Retain selection (including backwards selections) without freezing live counts.
  const {anchorNode,anchorOffset,focusNode,focusOffset}=selection,oldLength=text.data.length;
  const offset=(container,position)=>container===text?(position===oldLength?value.length:Math.min(position,value.length)):position;
  text.data=value;
  selection.setBaseAndExtent(anchorNode,offset(anchorNode,anchorOffset),focusNode,offset(focusNode,focusOffset));
}
window.setSelectableText=setSelectableText;
const I=ClickPulseI18n;
const T=ClickPulseThemes;
let currentTheme=T.get(window.clickpulseTheme).name;
T.apply(document.documentElement,currentTheme);
const t=(key,values={})=>I.t(key,values);
const n=value=>I.number(value);
I.apply(document);
$('theme-select').value=currentTheme;
for(const select of [$('theme-select'),$('share-theme')])for(const option of select.options)option.dataset.swatch=T.get(option.value).accent;
const Dropdowns=ClickPulseDropdowns.create(document,window);
const total=c=>(c?.keyboard||0)+(c?.mouse||0);
const send=(action,values={})=>window.ipc?.postMessage(JSON.stringify({action,...values}));
let miniData=null;
let data=null,page='overview',toastTimer;
let recordingPaused=null;
let dataOperationBusy=false;
let updateState={status:'idle',current:'',version:null,can_install:false,update_command:null,automatic:true,received:0,total:0};
let updateSnoozeTimer=null;
let updateLastReceived=0;
let updateSpeedSamples=[];
let updateSpeedTimer=null;
const updateBusy=()=>['downloading','verifying','preparing','installing'].includes(updateState.status);
const updateInstalling=()=>['preparing','installing'].includes(updateState.status);
function formatBytes(bytes){
  if(bytes<1024)return bytes+' B';
  if(bytes<1024*1024)return(bytes/1024).toFixed(1)+' KB';
  return(bytes/(1024*1024)).toFixed(1)+' MB';
}
function calculateDownloadSpeed(){
  if(updateSpeedSamples.length<2)return'';
  const now=Date.now(),latest=updateSpeedSamples.at(-1);
  if(now-latest.time>2000)return formatBytes(0)+'/s';
  const earliest=updateSpeedSamples[0],elapsed=(latest.time-earliest.time)/1000;
  if(elapsed<0.25||latest.bytes<=earliest.bytes)return'';
  return formatBytes((latest.bytes-earliest.bytes)/elapsed)+'/s';
}
function trackDownloadProgress(state,wasDownloading){
  const now=Date.now(),received=Math.max(0,Number(state.received)||0);
  if(!wasDownloading||received<updateLastReceived)updateSpeedSamples=[{time:now,bytes:received}];
  else if(received!==updateLastReceived)updateSpeedSamples.push({time:now,bytes:received});
  updateLastReceived=received;
  updateSpeedSamples=updateSpeedSamples.filter(sample=>now-sample.time<=5000).slice(-30);
  if(updateSpeedTimer===null)updateSpeedTimer=setInterval(()=>{if(updateState.status==='downloading')renderUpdateState();},1000);
}
function stopDownloadSpeed(){
  if(updateSpeedTimer!==null){clearInterval(updateSpeedTimer);updateSpeedTimer=null;}
  updateLastReceived=0;updateSpeedSamples=[];
}
function closeMiniUpdate(){
  const panel=$('mini-update-panel'),trigger=$('mini-update');
  if(!panel||!trigger)return;
  panel.hidden=true;trigger.setAttribute('aria-expanded','false');
}
function renderMiniUpdate(){
  const trigger=$('mini-update'),panel=$('mini-update-panel');
  if(!trigger||!panel)return;
  if(updateSnoozeTimer!==null){clearTimeout(updateSnoozeTimer);updateSnoozeTimer=null;}
  const version=updateState.version,view=window.presentationView||{};
  const until=Number(view.update_snoozed_until),sameVersion=view.update_snoozed_version===version;
  const snoozed=sameVersion&&Number.isFinite(until)&&Date.now()/1000<until;
  const available=['available','ready'].includes(updateState.status)&&!!version;
  const offered=available&&!snoozed;
  const header=$('header-update'),headerBusy=updateBusy();
  if(header){
    const shouldShow=available||headerBusy;
    header.hidden=!shouldShow;
    header.disabled=headerBusy;
    header.classList.toggle('update-header-active',shouldShow&&available);
    header.classList.toggle('update-header-busy',shouldShow&&headerBusy);
    if(shouldShow){
      let headerText='',headerTitle='';
      if(updateState.status==='downloading'){
        const hasTotal=updateState.total>0,percent=hasTotal?Math.min(100,Math.floor(updateState.received/updateState.total*100)):0,speed=calculateDownloadSpeed();
        headerText=hasTotal?t('update.downloading_short',{percent}):t('update.updating');
        headerTitle=(hasTotal?t('update.downloading',{percent}):t('update.updating'))+(speed?' · '+speed:'');
      }else if(updateState.status==='verifying'){headerText=t('update.verifying_short');headerTitle=t('update.verifying');}
      else if(['preparing','installing'].includes(updateState.status)){headerText=t('update.installing_short');headerTitle=t('update.restarting');}
      else{headerText=t('update.available_short');headerTitle=t('update.mini_title',{version});}
      $('header-update-text').textContent=headerText;
      header.title=headerTitle;
      header.setAttribute('aria-label',headerTitle);
    }
  }
  const miniOffered=offered&&updateState.automatic!==false;
  trigger.hidden=!miniOffered;
  if(!miniOffered){closeMiniUpdate();if(snoozed){const delay=Math.min(2147483647,Math.max(0,until*1000-Date.now()));updateSnoozeTimer=setTimeout(()=>{updateSnoozeTimer=null;renderMiniUpdate();},delay);}return;}
  $('mini-update-title').textContent=t('update.mini_title',{version});
  const install=$('mini-update-install');
  install.textContent=t('update.install');
  install.dataset.action='install';
}
function renderUpdateState(){
  const button=$('check-updates'),status=$('update-status'),details=$('update-details');
  if(!button||!status||!details)return;
  const state=updateState,available=['available','ready'].includes(state.status),managed=!!state.update_command;
  const currentVersion=$('update-current-version');
  if(currentVersion)setSelectableText(currentVersion,state.current?t('update.current_version',{version:state.current}):'');
  const hasInstallError=!!state.install_error;
  const key={checking:'update.checking',current:'update.current',ready:'update.ready',available:managed||state.can_install?'update.available':'update.manual',error:'update.failed',verifying:'update.verifying',preparing:'update.preparing',installing:'update.restarting'}[state.status];
  const hasTotal=state.total>0,percent=hasTotal?Math.min(100,Math.floor(state.received/state.total*100)):0;
  const speed=state.status==='downloading'?calculateDownloadSpeed():'';
  const progress=state.status==='downloading'?(hasTotal?t('update.downloading',{percent}):t('update.updating'))+(speed?' · '+speed:''):'';
  const text=state.status==='downloading'?progress:key?t(key,{version:state.version||state.current}):state.current?t('update.version',{version:state.current}):'';
  setSelectableText(status,text);
  const managedHint=$('update-managed');
  if(managedHint){managedHint.hidden=!managed;setSelectableText(managedHint,managed?t('update.managed',{manager:state.update_command.startsWith('winget ')?'WinGet':'Scoop',command:state.update_command}):'');}
  const installHelp=$('update-install-help');
  if(installHelp){installHelp.hidden=!available||state.can_install||state.automatic===false;setSelectableText(installHelp,state.update_command?t('update.managed',{manager:state.update_command.startsWith('winget ')?'WinGet':'Scoop',command:state.update_command}):hasInstallError?t('update.install_unavailable',{reason:state.install_error}):t('update.install_help'));}
  // Demo, read-only and independent sessions cannot schedule checks or change
  // the installed app's preference, so show why the switch is unavailable.
  const scheduled=state.automatic!==false;
  const automatic=$('automatic-updates'),last=$('update-last-checked');
  if(automatic){automatic.checked=scheduled&&window.presentationView?.auto_check_updates!==false;automatic.disabled=!scheduled||updateInstalling();}
  const unavailable=$('update-automatic-unavailable');
  if(unavailable)unavailable.hidden=scheduled;
  const checked=window.presentationView?.last_update_check;
  const valid=scheduled&&Number.isFinite(checked)&&Math.abs(checked)<=8640000000000;
  if(last){last.hidden=!valid;setSelectableText(last,valid?t('update.last_checked',{time:I.date(checked*1000,{year:'numeric',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})}):'');}
  button.textContent=t(state.status==='checking'?'update.checking':updateBusy()?'update.updating':available&&!managed?'update.install':'update.check');
  button.disabled=dataOperationBusy||state.status==='checking'||updateBusy();
  button.setAttribute('aria-busy',String(state.status==='checking'||updateBusy()));
  details.hidden=!available&&state.status!=='error';
  renderMiniUpdate();
}
window.renderUpdatePreferences=renderUpdateState;
window.receiveUpdateState=state=>{
  const wasDownloading=updateState.status==='downloading',nextStatus=state.status??updateState.status;
  if(nextStatus==='downloading')trackDownloadProgress(state,wasDownloading);
  else if(wasDownloading)stopDownloadSpeed();
  Object.assign(updateState,state);renderDataOperation();
};
window.receiveUpdateAvailable=version=>window.toast(t(updateState.update_command?'update.found_managed':'update.found',{version,command:updateState.update_command}),8000);
const updateCompleteOverlay=$('update-complete-overlay');
const updateCompleteSurfaces=[document.querySelector('main'),document.querySelector('.sidebar'),$('mini-widget')];
let updateCompletePreviousFocus=null,updateCompleteNotice=null;
function closeUpdateComplete(){
  if(!updateCompleteOverlay||updateCompleteOverlay.hidden)return;
  updateCompleteOverlay.hidden=true;updateCompleteNotice=null;for(const surface of updateCompleteSurfaces)surface.inert=false;updateCompletePreviousFocus?.focus();
}
function renderUpdateComplete(notice){
  $('update-complete-description').textContent=t('update.completed_description',{version:notice.version});
  const chinese=String(I.locale||'').toLowerCase().startsWith('zh');
  const localized=chinese?notice.notes_zh_cn:notice.notes;
  const notes=Array.isArray(localized)&&localized.length?localized:[t('update.notes_unavailable')];
  $('update-complete-list').replaceChildren(...notes.map(note=>{const item=document.createElement('li');item.textContent=String(note);return item;}));
}
function openUpdateComplete(notice){
  if(!updateCompleteOverlay)return;
  Dropdowns.closeAll();updateCompletePreviousFocus=document.activeElement;updateCompleteNotice=notice;renderUpdateComplete(notice);
  updateCompleteOverlay.hidden=false;for(const surface of updateCompleteSurfaces)surface.inert=true;$('update-complete-done').focus();
}
$('update-complete-close')?.addEventListener('click',closeUpdateComplete);
$('update-complete-done')?.addEventListener('click',closeUpdateComplete);
updateCompleteOverlay?.addEventListener('click',event=>{if(event.target===updateCompleteOverlay)closeUpdateComplete();});
updateCompleteOverlay?.addEventListener('keydown',event=>{
  if(event.key==='Escape'){event.preventDefault();closeUpdateComplete();}
  if(event.key==='Tab'){
    const focusable=[$('update-complete-close'),$('update-complete-done')],index=focusable.indexOf(document.activeElement);
    event.preventDefault();focusable[(index+(event.shiftKey?-1:1)+focusable.length)%focusable.length].focus();
  }
});
// An ad-hoc signed update can leave macOS showing a stale, ineffective grant.
let updatedThisLaunch=false;
window.receiveUpdateNotice=notice=>{
  updatedThisLaunch=updatedThisLaunch||!!notice.success;
  if(notice.success)openUpdateComplete(notice);else window.toast(t('update.failed_last',{version:notice.version}));
  if(data)renderPermission();
};
$('check-updates')?.addEventListener('click',()=>{
  if(dataOperationBusy||updateBusy()||updateState.status==='checking')return;
  send(['available','ready'].includes(updateState.status)&&!updateState.update_command?'install_update':'check_updates');
});
$('update-details')?.addEventListener('click',event=>{event.preventDefault();send('update_release');});
$('header-update')?.addEventListener('click',()=>{
  if(updateBusy()||!['available','ready'].includes(updateState.status))return;
  send(updateState.automatic===false?'update_release':'install_update');
});
$('automatic-updates')?.addEventListener('change',event=>{
  if(updateInstalling()||updateState.automatic===false)return;
  send('automatic_updates',{enabled:event.target.checked});
});
$('mini-update')?.addEventListener('click',()=>{
  const panel=$('mini-update-panel'),opening=panel.hidden;
  panel.hidden=!opening;$('mini-update').setAttribute('aria-expanded',String(opening));
  if(opening)$('mini-update-install').focus();
});
$('mini-update-close')?.addEventListener('click',()=>{closeMiniUpdate();$('mini-update').focus();});
$('mini-update-panel')?.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();closeMiniUpdate();$('mini-update').focus();}});
$('mini-update-install')?.addEventListener('click',()=>{
  closeMiniUpdate();send($('mini-update-install').dataset.action==='details'?'update_release':'install_update');
});
$('mini-update-defer')?.addEventListener('click',()=>{
  if(!updateState.version)return;
  const now=Math.floor(Date.now()/1000),version=updateState.version;
  Object.assign(window.presentationView,{update_snoozed_version:version,update_snoozed_until:now+3*24*60*60});
  closeMiniUpdate();renderMiniUpdate();send('defer_update',{version});
});

// Feedback dialog: contact the developer via the WeChat QR code.
const feedbackOverlay=$('feedback-overlay');
let feedbackPreviousFocus=null;
function openFeedback(){
  if(!feedbackOverlay||!feedbackOverlay.hidden)return;
  Dropdowns.closeAll();
  feedbackPreviousFocus=document.activeElement;
  for(const surface of [document.querySelector('main'),document.querySelector('.sidebar'),$('mini-widget')])surface.inert=true;
  feedbackOverlay.hidden=false;
  $('feedback-done').focus();
}
function closeFeedback(){
  feedbackOverlay.hidden=true;
  for(const surface of [document.querySelector('main'),document.querySelector('.sidebar'),$('mini-widget')])surface.inert=false;
  feedbackPreviousFocus?.focus();
}
$('feedback-open')?.addEventListener('click',openFeedback);
for(const link of document.querySelectorAll('.about-card [data-github-link]'))link.addEventListener('click',event=>{
  event.preventDefault();
  send('github_link',{target:link.dataset.githubLink});
});
$('feedback-done')?.addEventListener('click',closeFeedback);
feedbackOverlay?.addEventListener('click',event=>{if(event.target===feedbackOverlay)closeFeedback();});
feedbackOverlay?.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();closeFeedback();}});

const LEADERBOARD_MAX_PAGES=10;
const LEADERBOARD_REQUEST_TIMEOUT=30000;
let leaderboardPeriod='today',leaderboardAllTimeSupported=true,leaderboardRequestPeriod='today',leaderboardBusy=false,leaderboardEditing=false,leaderboardRenamePending=false,leaderboardRenameValue='',demoLeaderboardRole=null,leaderboardState={profile:{joined:false},board:null},leaderboardPage=0,leaderboardRequestTimer=null,leaderboardRequestId=0,leaderboardBackgroundRequestId=0,leaderboardDevicesRequestId=0,leaderboardSyncRejected='';
const LEADERBOARD_ROLES=['developer','designer','product_manager','operations','marketing','data','engineer','researcher','teacher','writer','student','office','finance','sales','hr','customer_support','legal','medical','freelancer','other'];
const LEADERBOARD_HONORS={
  today:[
    {min:10000,key:'king',tone:'amber',icon:'king'},
    {min:7500,key:'intense',tone:'bronze',icon:'lightning'},
    {min:5000,key:'warrior',tone:'blue',icon:'keyboard'},
    {min:3000,key:'dedicated',tone:'neutral',icon:'sprout'},
    {min:1000,key:'steady',tone:'silver',icon:'coffee'},
    {min:0,key:'focused',tone:'green',icon:'hourglass'}
  ],
  week:[
    {min:70000,key:'king',tone:'amber',icon:'king'},
    {min:52500,key:'intense',tone:'bronze',icon:'lightning'},
    {min:35000,key:'warrior',tone:'blue',icon:'keyboard'},
    {min:21000,key:'dedicated',tone:'neutral',icon:'sprout'},
    {min:7000,key:'steady',tone:'silver',icon:'coffee'},
    {min:0,key:'focused',tone:'green',icon:'hourglass'}
  ]
};
const LEADERBOARD_HONOR_FALLBACK=LEADERBOARD_HONORS.today[LEADERBOARD_HONORS.today.length-1];
const LEADERBOARD_HONOR_ICONS={
  king:[['path',{d:'M5 7 3.5 4 7 5.5 12 2l5 3.5L20.5 4 19 7'}],['path',{d:'M7 9c-1.6 1.3-2.5 3.2-2.5 5.4C4.5 18.1 7.3 21 12 21s7.5-2.9 7.5-6.6c0-2.2-.9-4.1-2.5-5.4'}],['circle',{cx:9,cy:14,r:.8,fill:'currentColor',stroke:'none'}],['circle',{cx:15,cy:14,r:.8,fill:'currentColor',stroke:'none'}],['path',{d:'M9 17.3c1.8 1 4.2 1 6 0'}]],
  lightning:[['path',{d:'m13.2 2-8 11h6l-.4 9 8-12h-6Z'}]],
  keyboard:[['rect',{x:3,y:6,width:18,height:12,rx:2}],['path',{d:'M6 10h.01M9 10h.01M12 10h.01M15 10h.01M18 10h.01M7 14h10'}]],
  hourglass:[['path',{d:'M6 3h12M6 21h12M8 3v4c0 2 1.5 3.4 4 5-2.5 1.6-4 3-4 5v4m8-18v4c0 2-1.5 3.4-4 5 2.5 1.6 4 3 4 5v4'}]],
  sprout:[['path',{d:'M12 21v-9'}],['path',{d:'M12 13c-4.4 0-7-2.3-7-6 4.3 0 7 2.1 7 6ZM12 16c4.4 0 7-2.3 7-6-4.3 0-7 2.1-7 6Z'}]],
  briefcase:[['rect',{x:3,y:7,width:18,height:13,rx:2}],['path',{d:'M8 7V5c0-1.1.9-2 2-2h4c1.1 0 2 .9 2 2v2M3 12h18M10 12v2h4v-2'}]],
  coffee:[['path',{d:'M5 8h12v6a5 5 0 0 1-5 5h-2a5 5 0 0 1-5-5Z'}],['path',{d:'M17 10h1.5a2.5 2.5 0 0 1 0 5H17M8 4c1 1 .1 2 0 3m4-3c1 1 .1 2 0 3'}]]
};
function leaderboardRoleLabel(role){return t('leaderboard.role.'+(role||'other'));}
function leaderboardHonorRules(board){
  const defaults=LEADERBOARD_HONORS[board?.period]||LEADERBOARD_HONORS.today;
  const rules=board?.honor_rules;
  if(!Array.isArray(rules)||!rules.length||rules.length>32||!rules.every((rule,index)=>
    Number.isSafeInteger(rule?.min)&&(index===0?rule.min===0:rule.min>rules[index-1].min)&&
    typeof rule.title==='string'&&rule.title.trim()&&rule.title.length<=40))return defaults;
  return rules.slice().reverse().map(({min,title,key})=>{
    const style=defaults.find(item=>item.key===key);
    return {...(style||LEADERBOARD_HONOR_FALLBACK),min,title:style?t(`leaderboard.honor.${style.key}`):title};
  });
}
function leaderboardHonorIcon(name){
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
  for(const [tag,attributes] of LEADERBOARD_HONOR_ICONS[name]){const node=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [key,value] of Object.entries(attributes))node.setAttribute(key,String(value));svg.append(node);}
  return svg;
}
function updateLeaderboardHonorHeading(){
  const heading=$('leaderboard-honor-heading'),help=$('leaderboard-honor-help'),label=t(leaderboardPeriod==='week'?'leaderboard.honor_week':'leaderboard.honor_today'),disclaimer=t('leaderboard.honor_disclaimer');
  heading.textContent=label;help.dataset.tooltip=`${label} · ${disclaimer}`;help.setAttribute('aria-label',disclaimer);
}
function buildRoleOptions(select,selected){select.replaceChildren(...LEADERBOARD_ROLES.map(role=>{const option=document.createElement('option');option.value=role;option.textContent=leaderboardRoleLabel(role);return option;}));select.value=selected||'other';Dropdowns.sync(select);}
function applyDemoLeaderboardRole(state){
  if(!state.profile?.demo)return state;
  demoLeaderboardRole=demoLeaderboardRole||state.profile.role||'other';state.profile.role=demoLeaderboardRole;
  const self=state.board?.entries?.find(entry=>entry.is_self||entry.member_id===state.profile.member_id);
  if(self)self.role=demoLeaderboardRole;
  if(state.board?.self_entry&&(state.board.self_entry.is_self||state.board.self_entry.member_id===state.profile.member_id))state.board.self_entry.role=demoLeaderboardRole;
  return state;
}
function leaderboardAvatar(node,avatar,nickname){
  const url=typeof avatar?.url==='string'?avatar.url.trim():'';
  const hasImage=!!url;
  node.replaceChildren();node.textContent='';
  node.classList.toggle('has-image',hasImage);
  node.dataset.avatar=hasImage?'image':'default';
  if(!hasImage)node.textContent=avatar?.initial||[...String(nickname||'?')][0]?.toUpperCase()||'?';
  node.style.backgroundColor=hasImage?'transparent':(avatar?.color||'var(--blue)');
  node.style.backgroundImage=hasImage?`url("${url.replace(/["\\]/g,'')}")`:'';
}
function setLeaderboardBusy(busy){
  leaderboardBusy=busy;if(busy)armLeaderboardRequestTimeout();else clearLeaderboardRequestTimer();$('leaderboard-loading').hidden=!busy;
  $('leaderboard-board').classList.toggle('is-refreshing',busy);$('leaderboard-board').setAttribute('aria-busy',String(busy));
  $('leaderboard-sync').classList.toggle('is-loading',busy);
  for(const id of ['leaderboard-join-button','leaderboard-recover-button','leaderboard-sync','leaderboard-name-edit','leaderboard-name-input','leaderboard-name-save','leaderboard-name-cancel','leaderboard-avatar-change','leaderboard-avatar-delete','leaderboard-leave','leaderboard-role','leaderboard-role-edit','leaderboard-load-more','leaderboard-visibility'])$(id).disabled=busy;
  Dropdowns.sync('leaderboard-role');Dropdowns.sync('leaderboard-role-edit');
  for(const button of document.querySelectorAll('[data-leaderboard-period]'))button.disabled=busy;
}
function setLeaderboardEditing(editing){
  leaderboardEditing=editing;
  $('leaderboard-name-display').hidden=editing;$('leaderboard-name-form').hidden=!editing;
  if(editing){const input=$('leaderboard-name-input');input.value=leaderboardState.profile?.nickname||'';input.focus();input.select?.();}
}
function nextLeaderboardRequestId(){leaderboardRequestId+=1;return leaderboardRequestId;}
function nextLeaderboardDevicesRequestId(){leaderboardDevicesRequestId+=1;return leaderboardDevicesRequestId;}
function clearLeaderboardRequestTimer(){if(leaderboardRequestTimer){clearTimeout(leaderboardRequestTimer);leaderboardRequestTimer=null;}}
function armLeaderboardRequestTimeout(requestId=leaderboardRequestId){clearLeaderboardRequestTimer();leaderboardRequestTimer=setTimeout(()=>{if(requestId!==leaderboardRequestId)return;leaderboardRequestTimer=null;leaderboardBusy=false;setLeaderboardBusy(false);$('leaderboard-error').textContent=t('leaderboard.request_timeout');$('leaderboard-error').hidden=false;},LEADERBOARD_REQUEST_TIMEOUT);}
function requestLeaderboard(sync=false,page=1){
  if(page>LEADERBOARD_MAX_PAGES){window.toast(t('leaderboard.page_limit'));return;}
  if(leaderboardBusy)return;
  const request_id=nextLeaderboardRequestId();
  setLeaderboardBusy(true);$('leaderboard-error').hidden=true;
  const refresh=sync&&leaderboardState.profile?.joined&&!leaderboardState.profile?.demo;
  leaderboardRequestPeriod=leaderboardPeriod;
  send(refresh?'leaderboard_sync':'leaderboard',refresh?{period:leaderboardPeriod,request_id}:{period:leaderboardPeriod,page,request_id});
}
function applyLeaderboardPeriodChrome(){
  const cumulative=leaderboardPeriod==='all';
  $('leaderboard-board').dataset.period=leaderboardPeriod;$('leaderboard-honor-column').hidden=cumulative;$('leaderboard-honor-note').hidden=cumulative;$('leaderboard-range').classList.toggle('leaderboard-range-explainer',cumulative);$('leaderboard-range').textContent=cumulative?t('leaderboard.all_range'):'';
  const buttons=[...document.querySelectorAll('[data-leaderboard-period]')];
  for(const button of buttons){if(button.dataset.leaderboardPeriod==='all')button.hidden=!leaderboardAllTimeSupported;const active=button.dataset.leaderboardPeriod===leaderboardPeriod;button.classList.toggle('selected',active);button.setAttribute('aria-pressed',String(active));}
  $('leaderboard-period-segments').dataset.count=String(buttons.filter(button=>!button.hidden).length);
}
function leaderboardServerRejectsAllTime(message){return /^(leaderboard_server_(invalid_request|not_found)|http status: (400|404|405))$/.test(String(message||''));}
function dropLeaderboardAllTimePeriod(){
  leaderboardAllTimeSupported=false;
  const wasCumulative=leaderboardPeriod==='all';
  if(wasCumulative){leaderboardPeriod='today';$('leaderboard-period-segments').dataset.period='today';$('leaderboard-error').hidden=true;}
  applyLeaderboardPeriodChrome();updateLeaderboardHonorHeading();
  window.toast(t('leaderboard.all_unavailable'));
  if(wasCumulative){clearLeaderboardBoardView();requestLeaderboard(false);}
}
function clearLeaderboardBoardView(){
  leaderboardPage=0;$('leaderboard-load-more').hidden=true;$('leaderboard-rows').replaceChildren();$('leaderboard-count').textContent='';$('leaderboard-empty').hidden=true;$('leaderboard-sync-status').textContent='';
}
function renderLeaderboard(){
  const {profile={joined:false}}=leaderboardState,cumulative=leaderboardPeriod==='all';
  // A cumulative board and a dated board never stand in for each other.
  const stale=cumulative||leaderboardState.board?.period==='all';
  const board=leaderboardState.board&&(stale?leaderboardState.board.period===leaderboardPeriod:true)?leaderboardState.board:null;
  const joined=!!profile.joined,activitySupported=profile.activity_supported===true;
  applyLeaderboardPeriodChrome();updateLeaderboardHonorHeading();
  if(!joined&&leaderboardEditing)setLeaderboardEditing(false);
  $('leaderboard-join').hidden=joined;$('leaderboard-profile').hidden=!joined;
  $('leaderboard-profile-actions').hidden=!!profile.demo;$('leaderboard-name-edit').hidden=!!profile.demo;$('leaderboard-role-edit').disabled=leaderboardBusy;
  $('leaderboard-sync-label').textContent=t(joined&&!profile.demo?'leaderboard.sync':'leaderboard.refresh');
  if(joined){
    $('leaderboard-profile-name').textContent=profile.nickname;
    $('leaderboard-role-edit').value=profile.role||'other';Dropdowns.sync('leaderboard-role-edit');
    const self=board?.entries?.find(entry=>entry.is_self||entry.member_id===profile.member_id)||board?.self_entry;
    leaderboardAvatar($('leaderboard-avatar'),self?.avatar,profile.nickname);
    $('leaderboard-avatar-delete').hidden=!self?.avatar?.url;
    $('leaderboard-sync-status').textContent=board?(board.self_rank?t('leaderboard.my_rank',{rank:n(board.self_rank)}):t('leaderboard.not_ranked')):'';
    $('leaderboard-visibility-row').hidden=!activitySupported;
    $('leaderboard-visibility').checked=activitySupported&&!!profile.activity_visible;
  }
  const rendered=(board?.entries||[]).slice();
  if(board?.self_entry&&!rendered.some(entry=>entry.member_id===board.self_entry.member_id))rendered.push(board.self_entry);
  const honors=leaderboardHonorRules(board);
  const rows=rendered.map(entry=>{
    const selfRow=!!entry.is_self||entry.member_id===profile.member_id;
    const row=document.createElement('tr');row.classList.toggle('leaderboard-self',selfRow);
    const rank=document.createElement('td'),rankBadge=document.createElement('span'),rankValue=Number(entry.rank);
    rank.className='leaderboard-rank-cell';rankBadge.className='leaderboard-rank';rankBadge.textContent=n(entry.rank);
    if(rankValue>=1&&rankValue<=3)rankBadge.className+=` leaderboard-rank-top leaderboard-rank-${rankValue}`;
    rank.append(rankBadge);
    const member=document.createElement('td'),wrap=document.createElement('div'),avatar=document.createElement('span'),name=document.createElement('span'),role=document.createElement('span');
    wrap.className='leaderboard-member';avatar.className='leaderboard-avatar';leaderboardAvatar(avatar,entry.avatar,entry.nickname);name.className='leaderboard-member-name';name.textContent=entry.nickname;
    if(selfRow){const you=document.createElement('span');you.className='leaderboard-you';you.textContent=t('leaderboard.you');name.append(' ',you);}
    role.className='leaderboard-role';role.textContent=leaderboardRoleLabel(entry.role);wrap.append(avatar,name,role);member.append(wrap);
    const totalValue=Number(entry.total),honor=honors.find(item=>totalValue>=item.min)||LEADERBOARD_HONOR_FALLBACK,honorCell=document.createElement('td'),honorBadge=document.createElement('span'),honorLabel=document.createElement('span'),honorTitle=honor.title??t(`leaderboard.honor.${honor.key}`),honorTooltip=t('leaderboard.honor_tooltip',{title:honorTitle,total:Number.isFinite(totalValue)&&totalValue>=0?n(totalValue):'—',rank:Number.isFinite(rankValue)?n(rankValue):'—'});
    honorCell.className='leaderboard-honor-cell';honorBadge.className=`leaderboard-honor-badge leaderboard-honor-${honor.tone}`;honorBadge.dataset.tooltip=honorTooltip;honorBadge.setAttribute('role','img');honorBadge.setAttribute('aria-label',honorTooltip);honorLabel.className='leaderboard-honor-label';honorLabel.textContent=honorTitle;honorBadge.append(leaderboardHonorIcon(honor.icon),honorLabel);honorCell.append(honorBadge);
    if(joined&&!profile.demo&&activitySupported){row.classList.toggle('leaderboard-clickable',true);row.tabIndex=0;row.setAttribute('role','button');row.setAttribute('aria-label',`${t('leaderboard.activity_title')}: ${entry.nickname}`);row.addEventListener('click',()=>openLeaderboardActivity(entry));row.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();openLeaderboardActivity(entry);}});}
    const keyboard=document.createElement('td'),mouse=document.createElement('td'),sum=document.createElement('td');keyboard.className='leaderboard-number';mouse.className='leaderboard-number';sum.className='leaderboard-number leaderboard-total-cell';keyboard.textContent=n(entry.keyboard);mouse.textContent=n(entry.mouse);sum.textContent=n(entry.total);row.append(rank,member,...(cumulative?[]:[honorCell]),keyboard,mouse,sum);return row;
  });
  const body=$('leaderboard-rows');body.replaceChildren(...rows);$('leaderboard-empty').classList.toggle('is-error',false);$('leaderboard-empty').textContent=t('leaderboard.empty');$('leaderboard-empty').hidden=!board||rows.length!==0;
  $('leaderboard-range').textContent=cumulative?t('leaderboard.all_range'):board?`${board.starts_on} — ${board.ends_on}`:'';
  const shown=rendered.length,hasTotals=Number(board?.total_pages)>0||Number(board?.total_entries)>0,total=hasTotals?Number(board.total_entries):shown;
  $('leaderboard-count').textContent=board?t('leaderboard.showing',{shown:n(shown),total:n(total)}):'';
  $('leaderboard-load-more').hidden=!board||board.page>=Math.min(board.total_pages,LEADERBOARD_MAX_PAGES);
  if(body.animate&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches)body.animate([{opacity:.25},{opacity:1}],{duration:160,easing:'ease-out'});
  requestLeaderboardDevices();
}
window.receiveLeaderboard=(requestId,state)=>{
  if(state===undefined){state=requestId;requestId=leaderboardRequestId;}
  if(requestId!==leaderboardRequestId)return;
  if(state.board?.period&&state.board.period!==leaderboardPeriod)state={...state,board:leaderboardState.board?.period===leaderboardPeriod?leaderboardState.board:null};
  const renamed=leaderboardRenamePending&&state.profile?.nickname===leaderboardRenameValue;
  if(leaderboardRenamePending&&!renamed)return;
  clearLeaderboardRequestTimer();
  const joinedBefore=!!leaderboardState.profile?.joined;leaderboardRenamePending=false;leaderboardRenameValue='';
  const incoming=applyDemoLeaderboardRole(state),page=incoming.board?.page||1;
  if(page>1&&leaderboardState.board?.period===incoming.board?.period&&leaderboardState.board?.entries?.length){
    const existing=new Set(leaderboardState.board.entries.map(entry=>entry.member_id));
    const additions=(incoming.board.entries||[]).filter(entry=>!existing.has(entry.member_id));
    leaderboardState.board.entries=leaderboardState.board.entries.concat(additions);
    leaderboardState.board.page=page;
    leaderboardState.board.total_entries=incoming.board.total_entries;
    leaderboardState.board.total_pages=incoming.board.total_pages;
    leaderboardState.board.self_rank=incoming.board.self_rank;
    leaderboardState.board.self_entry=incoming.board.self_entry;
    leaderboardState.board.honor_rules=incoming.board.honor_rules;
    leaderboardState.profile=incoming.profile;
  }else{
    leaderboardState=incoming;
  }
  leaderboardPage=page;setLeaderboardBusy(false);if(renamed)setLeaderboardEditing(false);renderLeaderboard();if(Array.isArray(state.recovery_codes)&&state.recovery_codes.length)showRecoveryCodes(state.recovery_codes);if(typeof state.recovered_days==='number'&&state.recovered_days>0)window.toast(t('leaderboard.recovery_imported',{count:state.recovered_days}));announceSyncRejected(state);if(!joinedBefore&&state.profile?.joined&&!state.skip_auto_sync)requestLeaderboard(true);
};
function announceSyncRejected(state){
  const rejected=Array.isArray(state?.sync?.rejected)?state.sync.rejected:[];
  const signature=rejected.join(',');
  if(!signature||signature===leaderboardSyncRejected)return;
  leaderboardSyncRejected=signature;
  window.toast(t('leaderboard.sync_kept',{count:n(rejected.length)}));
}
window.receiveLeaderboardBackground=(requestId,state)=>{
  if(state===undefined){state=requestId;requestId=leaderboardBackgroundRequestId+1;}
  announceSyncRejected(state);
  if(requestId<=leaderboardBackgroundRequestId||leaderboardBusy||(state.board?.period&&state.board.period!==leaderboardPeriod))return;
  leaderboardBackgroundRequestId=requestId;
  if(leaderboardPage>1){
    const board=leaderboardState.board;
    if(board&&state.board&&JSON.stringify(board.honor_rules)!==JSON.stringify(state.board.honor_rules)){
      board.honor_rules=state.board.honor_rules;renderLeaderboard();
    }
    return;
  }
  const incoming=applyDemoLeaderboardRole(state);
  if(incoming.profile?.joined){
    for(const key of ['activity_supported','activity_visible'])if(incoming.profile[key]===undefined&&leaderboardState.profile?.[key]!==undefined)incoming.profile[key]=leaderboardState.profile[key];
  }
  leaderboardState=incoming;renderLeaderboard();
};
function leaderboardErrorMessage(message){
  const text=String(message||'');
  const code=text.match(/leaderboard_server_([a-z_]+)/)?.[1];
  if(code){
    const known=new Set(['invalid_invite','invalid_nickname','invalid_role','invalid_visibility','invalid_stats','stats_decreased','invalid_avatar','invalid_recovery_code','invalid_request','unauthorized','rate_limited']);
    return known.has(code)?t(`leaderboard.error.${code}`):t('leaderboard.error.server');
  }
  return text.startsWith('http status: ')?t('leaderboard.error.server'):text;
}
window.receiveLeaderboardError=(requestId,message)=>{if(message===undefined){message=requestId;requestId=leaderboardRequestId;}if(requestId!==leaderboardRequestId)return;clearLeaderboardRequestTimer();leaderboardRenamePending=false;leaderboardRenameValue='';setLeaderboardBusy(false);
  if(leaderboardRequestPeriod==='all'&&leaderboardServerRejectsAllTime(message)){dropLeaderboardAllTimePeriod();return;}
  renderLeaderboard();const text=leaderboardErrorMessage(message);const inline=!!leaderboardState.profile?.joined&&!$('leaderboard-rows').children.length;$('leaderboard-count').textContent='';$('leaderboard-empty').textContent=inline?text:t('leaderboard.empty');$('leaderboard-empty').classList.toggle('is-error',inline);$('leaderboard-empty').hidden=!inline;$('leaderboard-error').textContent=text;$('leaderboard-error').hidden=inline;};
window.receiveLeaderboardCancelled=requestId=>{if(requestId===undefined)requestId=leaderboardRequestId;if(requestId!==leaderboardRequestId)return;clearLeaderboardRequestTimer();setLeaderboardBusy(false);};
let leaderboardDevicesMember=null;
function requestLeaderboardDevices(){
  const member=leaderboardState.profile?.joined&&!leaderboardState.profile?.demo?leaderboardState.profile.member_id:null;
  if(!member){leaderboardDevicesMember=null;$('leaderboard-devices').hidden=true;return;}
  if(leaderboardDevicesMember===member)return;
  leaderboardDevicesMember=member;send('leaderboard_devices',{request_id:nextLeaderboardDevicesRequestId()});
}
function renderLeaderboardDevices(devices){
  const list=$('leaderboard-devices-list'),wrap=$('leaderboard-devices'),items=Array.isArray(devices)?devices:[];
  wrap.hidden=items.length===0;
  list.replaceChildren(...items.map(device=>{
    const li=document.createElement('li');li.className='leaderboard-device';
    const info=document.createElement('div');info.className='leaderboard-device-info';
    let deviceName=device.name||t('leaderboard.device_unknown');
    if(String(device.id||'').startsWith('legacy-')&&deviceName==='Legacy device')deviceName=t('leaderboard.device_legacy');
    const name=document.createElement('strong');name.textContent=deviceName;
    const meta=document.createElement('span');meta.className='leaderboard-device-meta';
    let when='';if(!device.current&&typeof device.last_seen_at==='string'&&device.last_seen_at){const parsed=new Date(device.last_seen_at);when=isNaN(parsed.getTime())?'':parsed.toLocaleDateString();}
    meta.textContent=device.current?t('leaderboard.device_current'):t('leaderboard.device_last_seen',{when});
    info.append(name,meta);li.append(info);
    if(!device.current){
      const revoke=document.createElement('button');revoke.type='button';revoke.className='button';revoke.textContent=t('leaderboard.device_revoke');
      revoke.addEventListener('click',()=>openLeaderboardConfirm('device',()=>{send('leaderboard_revoke_device',{device_id:device.id,request_id:nextLeaderboardDevicesRequestId()});},{device_name:device.name||t('leaderboard.device_unknown')}));
      li.append(revoke);
    }
    return li;
  }));
}
window.receiveLeaderboardDevices=(requestId,state)=>{if(state===undefined){state=requestId;requestId=leaderboardDevicesRequestId;}if(requestId!==leaderboardDevicesRequestId)return;leaderboardDevicesMember=leaderboardState.profile?.member_id||null;renderLeaderboardDevices(state?.devices);};
window.receiveLeaderboardDevicesError=(requestId,message)=>{if(message===undefined){message=requestId;requestId=leaderboardDevicesRequestId;}if(requestId!==leaderboardDevicesRequestId)return;leaderboardDevicesMember=null;window.toast(leaderboardErrorMessage(message));};
const leaderboardConfirmOverlay=$('leaderboard-confirm-overlay');
const leaderboardConfirmSurfaces=[document.querySelector('main'),document.querySelector('.sidebar'),$('mini-widget')];
let leaderboardConfirmAction=null,leaderboardConfirmPreviousFocus=null,leaderboardConfirmKind=null;
function closeLeaderboardConfirm(){
  if(leaderboardConfirmOverlay.hidden)return;
  if(leaderboardConfirmKind==='visibility'&&$('leaderboard-visibility'))$('leaderboard-visibility').checked=!!leaderboardState.profile?.activity_visible;
  leaderboardConfirmOverlay.hidden=true;leaderboardConfirmAction=null;leaderboardConfirmKind=null;
  for(const surface of leaderboardConfirmSurfaces)surface.inert=false;
  leaderboardConfirmPreviousFocus?.focus();
}
function openLeaderboardConfirm(kind,action,values={}){
  Dropdowns.closeAll();leaderboardConfirmPreviousFocus=document.activeElement;leaderboardConfirmAction=action;leaderboardConfirmKind=kind;
  const leaving=kind==='leave',visibility=kind==='visibility',recovery=kind==='recovery',device=kind==='device';
  $('leaderboard-confirm-title').textContent=t(leaving?'leaderboard.leave_confirm_title':visibility?'leaderboard.visibility_confirm_title':recovery?'leaderboard.recovery_regenerate_confirm_title':device?'leaderboard.device_revoke_confirm_title':'leaderboard.join_confirm_title');
  $('leaderboard-confirm-description').textContent=t(leaving?'leaderboard.leave_confirm':visibility?'leaderboard.visibility_confirm':recovery?'leaderboard.recovery_regenerate_confirm':device?'leaderboard.device_revoke_confirm':'leaderboard.join_confirm',{nickname:values.nickname||'',device_name:values.device_name||''});
  $('leaderboard-confirm-note').textContent=t(leaving?'leaderboard.leave_confirm_note':visibility?'leaderboard.visibility_confirm_note':recovery?'leaderboard.recovery_regenerate_confirm_note':device?'leaderboard.device_revoke_confirm_note':'leaderboard.join_confirm_note');
  const submit=$('leaderboard-confirm-submit');submit.textContent=t(leaving?'leaderboard.leave':visibility?'leaderboard.visibility_enable':recovery?'leaderboard.recovery_regenerate':device?'leaderboard.device_revoke':'leaderboard.join');
  submit.classList.toggle('danger',leaving||device);submit.classList.toggle('solid',leaving);submit.classList.toggle('primary',!leaving&&!visibility&&!device);
  leaderboardConfirmOverlay.hidden=false;for(const surface of leaderboardConfirmSurfaces)surface.inert=true;submit.focus();
}
$('leaderboard-confirm-close')?.addEventListener('click',closeLeaderboardConfirm);
$('leaderboard-confirm-cancel')?.addEventListener('click',closeLeaderboardConfirm);
$('leaderboard-confirm-submit')?.addEventListener('click',()=>{const action=leaderboardConfirmAction;leaderboardConfirmKind=null;closeLeaderboardConfirm();action?.();});
leaderboardConfirmOverlay?.addEventListener('click',event=>{if(event.target===leaderboardConfirmOverlay)closeLeaderboardConfirm();});
leaderboardConfirmOverlay?.addEventListener('keydown',event=>{
  if(event.key==='Escape'){event.preventDefault();closeLeaderboardConfirm();}
  if(event.key==='Tab'){
    const focusable=[$('leaderboard-confirm-close'),$('leaderboard-confirm-cancel'),$('leaderboard-confirm-submit')],index=focusable.indexOf(document.activeElement);
    event.preventDefault();focusable[(index+(event.shiftKey?-1:1)+focusable.length)%focusable.length].focus();
  }
});
$('leaderboard-join-button')?.addEventListener('click',()=>{
  const invite_code=$('leaderboard-invite').value.trim(),nickname=$('leaderboard-nickname').value.trim(),role=$('leaderboard-role').value;
  if(!invite_code||!nickname){window.toast(t('leaderboard.required'));return;}
  openLeaderboardConfirm('join',()=>{const request_id=nextLeaderboardRequestId();setLeaderboardBusy(true);send('leaderboard_join',{invite_code,nickname,role,request_id});},{nickname});
});
function setLeaderboardJoinMode(mode){
  const recover=mode==='recover';$('leaderboard-join-new-form').hidden=recover;$('leaderboard-join-recover-form').hidden=!recover;
  for(const button of document.querySelectorAll('[data-join-mode]'))button.classList.toggle('selected',button.dataset.joinMode===mode);
  (recover?$('leaderboard-recovery-code'):$('leaderboard-invite')).focus();
}
for(const button of document.querySelectorAll('[data-join-mode]'))button.addEventListener('click',()=>setLeaderboardJoinMode(button.dataset.joinMode));
$('leaderboard-recover-button')?.addEventListener('click',()=>{
  const recovery_code=$('leaderboard-recovery-code').value.trim();
  if(!recovery_code){window.toast(t('leaderboard.recovery_required'));return;}
  const request_id=nextLeaderboardRequestId();setLeaderboardBusy(true);$('leaderboard-error').hidden=true;send('leaderboard_recover',{recovery_code,request_id});
});
$('leaderboard-recovery-code')?.addEventListener('keydown',event=>{if(event.key==='Enter'){$('leaderboard-recover-button').click();}});
function showRecoveryCodes(codes){
  const card=$('leaderboard-recovery-codes'),list=$('leaderboard-recovery-list');list.replaceChildren(...codes.map(code=>{const item=document.createElement('code');item.textContent=code;return item;}));card.hidden=false;card.scrollIntoView?.({block:'nearest'});
}
$('leaderboard-recovery-copy')?.addEventListener('click',async()=>{
  const value=[...$('leaderboard-recovery-list').querySelectorAll('code')].map(item=>item.textContent).join('\n');
  try{await navigator.clipboard?.writeText(value);window.toast(t('leaderboard.recovery_copied'));}catch{window.toast(value);}
});
$('leaderboard-recovery-done')?.addEventListener('click',()=>{$('leaderboard-recovery-codes').hidden=true;});
for(const button of document.querySelectorAll('[data-leaderboard-period]'))button.addEventListener('click',()=>{
  if(leaderboardBusy||button.dataset.leaderboardPeriod===leaderboardPeriod)return;
  const previous=leaderboardPeriod;leaderboardPeriod=button.dataset.leaderboardPeriod;$('leaderboard-period-segments').dataset.period=leaderboardPeriod;applyLeaderboardPeriodChrome();updateLeaderboardHonorHeading();if(previous==='all'||leaderboardPeriod==='all')clearLeaderboardBoardView();requestLeaderboard(false);
});
$('leaderboard-sync')?.addEventListener('click',()=>requestLeaderboard(true));
$('leaderboard-name-edit')?.addEventListener('click',()=>setLeaderboardEditing(true));
$('leaderboard-name-cancel')?.addEventListener('click',()=>setLeaderboardEditing(false));
$('leaderboard-name-save')?.addEventListener('click',()=>{
  const nickname=$('leaderboard-name-input').value.trim();
  if(!nickname){window.toast(t('leaderboard.nickname_required'));return;}
  if(nickname===leaderboardState.profile?.nickname){setLeaderboardEditing(false);return;}
  leaderboardRenamePending=true;leaderboardRenameValue=nickname.replace(/\s+/g,' ');const request_id=nextLeaderboardRequestId();setLeaderboardBusy(true);$('leaderboard-error').hidden=true;send('leaderboard_rename',{nickname,period:leaderboardPeriod,request_id});
});
$('leaderboard-name-input')?.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();$('leaderboard-name-save').click();}else if(event.key==='Escape'){event.preventDefault();setLeaderboardEditing(false);}});
$('leaderboard-role-edit')?.addEventListener('change',()=>{
  const role=$('leaderboard-role-edit').value;
  if(!role||role===leaderboardState.profile?.role)return;
  if(leaderboardState.profile?.demo){demoLeaderboardRole=role;applyDemoLeaderboardRole(leaderboardState);renderLeaderboard();return;}
  const request_id=nextLeaderboardRequestId();setLeaderboardBusy(true);$('leaderboard-error').hidden=true;send('leaderboard_role',{role,period:leaderboardPeriod,request_id});
});
$('leaderboard-recovery-regenerate')?.addEventListener('click',()=>{
  openLeaderboardConfirm('recovery',()=>{const request_id=nextLeaderboardRequestId();setLeaderboardBusy(true);$('leaderboard-error').hidden=true;send('leaderboard_recovery_codes',{request_id});});
});
$('leaderboard-avatar-change')?.addEventListener('click',()=>{const request_id=nextLeaderboardRequestId();setLeaderboardBusy(true);send('leaderboard_avatar',{period:leaderboardPeriod,request_id});});
$('leaderboard-avatar-delete')?.addEventListener('click',()=>{const request_id=nextLeaderboardRequestId();setLeaderboardBusy(true);send('leaderboard_avatar_delete',{period:leaderboardPeriod,request_id});});
$('leaderboard-leave')?.addEventListener('click',()=>{
  openLeaderboardConfirm('leave',()=>{const request_id=nextLeaderboardRequestId();setLeaderboardBusy(true);send('leaderboard_leave',{request_id});});
});
buildRoleOptions($('leaderboard-role'),'other');
buildRoleOptions($('leaderboard-role-edit'),'other');
let leaderboardActivityPreviousFocus=null,leaderboardActivityRequestId=0;
function openLeaderboardActivity(entry){
  if(!leaderboardState.profile?.joined)return;
  Dropdowns.closeAll();leaderboardActivityPreviousFocus=document.activeElement;
  $('leaderboard-activity-overlay').hidden=false;
  $('leaderboard-activity-title').textContent=entry.nickname||'';
  $('leaderboard-activity-subtitle').textContent=t('leaderboard.activity_loading');
  $('leaderboard-activity-summary').textContent='';
  const body=$('leaderboard-activity-body');body.replaceChildren();
  const spinner=document.createElement('div');spinner.className='leaderboard-activity-loading';body.append(spinner);
  leaderboardAvatar($('leaderboard-activity-avatar'),entry.avatar,entry.nickname);
  for(const surface of leaderboardConfirmSurfaces)surface.inert=true;
  $('leaderboard-activity-close').focus();
  const requestId=++leaderboardActivityRequestId;
  send('leaderboard_activity',{member_id:entry.member_id,days:30,request_id:requestId});
}
function closeLeaderboardActivity(){
  const overlay=$('leaderboard-activity-overlay');
  if(overlay.hidden)return;
  hudTooltip.hide();
  leaderboardActivityRequestId++;
  overlay.hidden=true;
  for(const surface of leaderboardConfirmSurfaces)surface.inert=false;
  leaderboardActivityPreviousFocus?.focus();
}
function renderActivityError(message){
  const body=$('leaderboard-activity-body');body.replaceChildren();
  const state=document.createElement('p');state.className='leaderboard-activity-state';state.textContent=message||t('leaderboard.activity_error');body.append(state);
  $('leaderboard-activity-summary').textContent='';
}
function renderLeaderboardActivity(data){
  const body=$('leaderboard-activity-body');body.replaceChildren();
  const days=Array.isArray(data.days)?data.days:[];
  $('leaderboard-activity-subtitle').textContent=t('leaderboard.activity_range',{days:n(30)});
  if(!days.length){
    const state=document.createElement('p');state.className='leaderboard-activity-state';state.textContent=t('leaderboard.activity_empty');body.append(state);
    $('leaderboard-activity-summary').textContent='';
    return;
  }
  const total=days.reduce((sum,day)=>sum+(Number(day.total)||0),0);
  const active=days.filter(day=>(Number(day.total)||0)>0).length;
  const peak=days.reduce((max,day)=>Math.max(max,Number(day.total)||0),0);
  $('leaderboard-activity-summary').textContent=t('leaderboard.activity_summary',{total:n(total),active:n(active),peak:n(peak)});
  const maxTotal=Math.max(1,peak),byDate=new Map(days.map(day=>[day.day,day]));
  const start=String(data.start_day||days[0]?.day||''),end=String(data.end_day||days[days.length-1]?.day||'');
  const normalized=[];
  if(/^\d{4}-\d{2}-\d{2}$/.test(start)&&/^\d{4}-\d{2}-\d{2}$/.test(end)){
    for(let date=new Date(start+'T00:00:00Z'),last=new Date(end+'T00:00:00Z');date<=last&&normalized.length<90;date.setUTCDate(date.getUTCDate()+1)){
      const key=date.toISOString().slice(0,10),day=byDate.get(key)||{day:key,keyboard:0,mouse:0,total:0};normalized.push(day);
    }
  }
  if(!normalized.length)normalized.push(...days);
  const heatmap=document.createElement('section');heatmap.className='leaderboard-activity-heatmap';heatmap.setAttribute('aria-label',t('chart.calendar'));
  const heatGrid=document.createElement('div');heatGrid.className='leaderboard-activity-heat-grid';
  const firstDate=new Date(String(normalized[0]?.day)+'T00:00:00Z'),padding=(firstDate.getUTCDay()+6)%7;
  for(let index=0;index<padding;index++){const blank=document.createElement('span');blank.className='leaderboard-activity-heat-cell blank';heatGrid.append(blank);}
  for(const day of normalized){
    const keyboard=Number(day.keyboard)||0,mouse=Number(day.mouse)||0,value=Number(day.total)||(keyboard+mouse),level=value?Math.max(1,Math.ceil(value/maxTotal*4)):0;
    const cell=document.createElement('span');cell.className=`leaderboard-activity-heat-cell level-${level}`;
    const detail=`${day.day||''} · ${t('common.keyboard')} ${n(keyboard)} · ${t('common.mouse')} ${n(mouse)} · ${t('history.total')} ${n(value)}`;
    cell.dataset.tooltip=detail;cell.setAttribute('role','img');cell.setAttribute('aria-label',detail);cell.tabIndex=0;heatGrid.append(cell);
  }
  const heatLegend=document.createElement('div');heatLegend.className='leaderboard-activity-heat-legend';
  const low=document.createElement('span');low.textContent=t('common.low');const high=document.createElement('span');high.textContent=t('common.high');
  heatLegend.append(low,...[0,1,2,3,4].map(level=>{const swatch=document.createElement('i');swatch.className=`leaderboard-activity-heat-cell level-${level}`;return swatch;}),high);
  heatmap.append(heatGrid,heatLegend);
  const chart=document.createElement('div');chart.className='leaderboard-activity-chart';chart.setAttribute('role','img');chart.setAttribute('aria-label',$('leaderboard-activity-summary').textContent);
  for(const day of normalized){
    const keyboard=Number(day.keyboard)||0,mouse=Number(day.mouse)||0;
    const column=document.createElement('div');column.className='leaderboard-activity-day';
    const bar=document.createElement('div');bar.className='leaderboard-activity-bar';
    const mouseBar=document.createElement('span');mouseBar.className='leaderboard-activity-mouse';mouseBar.style.height=`${Math.round(mouse/maxTotal*100)}%`;
    const keyboardBar=document.createElement('span');keyboardBar.className='leaderboard-activity-keyboard';keyboardBar.style.height=`${Math.round(keyboard/maxTotal*100)}%`;
    bar.append(keyboardBar,mouseBar);
    const label=document.createElement('span');label.className='leaderboard-activity-day-label';label.textContent=String(day.day||'').slice(8);
    column.append(bar,label);
    const detail=`${day.day||''} · ${t('common.keyboard')} ${n(keyboard)} · ${t('common.mouse')} ${n(mouse)} · ${t('history.total')} ${n(keyboard+mouse)}`;
    column.dataset.tooltip=detail;
    column.setAttribute('role','img');column.setAttribute('aria-label',detail);
    chart.append(column);
  }
  body.append(heatmap,chart);
}
window.receiveLeaderboardActivity=(requestId,data)=>{
  if(requestId!==leaderboardActivityRequestId||$('leaderboard-activity-overlay').hidden)return;
  if(!data||data.error)renderActivityError(t('leaderboard.activity_error'));else renderLeaderboardActivity(data);
};
window.receiveLeaderboardActivityError=(requestId,message)=>{
  if(requestId!==leaderboardActivityRequestId||$('leaderboard-activity-overlay').hidden)return;
  renderActivityError(t(message==='activity_private'?'leaderboard.activity_private':'leaderboard.activity_error'));
};
window.receiveLeaderboardVisibility=(requestId,state)=>{if(state===undefined){state=requestId;requestId=leaderboardRequestId;}if(requestId!==leaderboardRequestId)return;setLeaderboardBusy(false);if(state?.activity_visible!==undefined&&leaderboardState.profile){leaderboardState.profile.activity_visible=!!state.activity_visible;renderLeaderboard();}};
window.receiveLeaderboardVisibilityError=(requestId,message)=>{if(message===undefined){message=requestId;requestId=leaderboardRequestId;}if(requestId!==leaderboardRequestId)return;setLeaderboardBusy(false);window.toast(message);renderLeaderboard();};
$('leaderboard-load-more')?.addEventListener('click',()=>{if(!leaderboardBusy&&leaderboardState.board&&leaderboardPage<Math.min(leaderboardState.board.total_pages,LEADERBOARD_MAX_PAGES))requestLeaderboard(false,leaderboardPage+1);});
$('leaderboard-visibility')?.addEventListener('change',()=>{
  if(leaderboardBusy){$('leaderboard-visibility').checked=!!leaderboardState.profile?.activity_visible;return;}
  const visible=$('leaderboard-visibility').checked;
  if(leaderboardState.profile?.demo){$('leaderboard-visibility').checked=!!leaderboardState.profile.activity_visible;return;}
  if(visible){
    openLeaderboardConfirm('visibility',()=>{const request_id=nextLeaderboardRequestId();setLeaderboardBusy(true);send('leaderboard_visibility',{visible:true,request_id});});
  }else{
    const request_id=nextLeaderboardRequestId();setLeaderboardBusy(true);send('leaderboard_visibility',{visible:false,request_id});
  }
});
$('leaderboard-activity-close')?.addEventListener('click',closeLeaderboardActivity);
$('leaderboard-activity-overlay')?.addEventListener('click',event=>{if(event.target===$('leaderboard-activity-overlay'))closeLeaderboardActivity();});
$('leaderboard-activity-overlay')?.addEventListener('keydown',event=>{
  if(event.key==='Escape'){event.preventDefault();closeLeaderboardActivity();}
  else if(event.key==='Tab'){const focusable=[$('leaderboard-activity-close')],index=focusable.indexOf(document.activeElement);event.preventDefault();focusable[(index+(event.shiftKey?-1:1)+focusable.length)%focusable.length].focus();}
});

function renderDataOperation(){
  $('data-operation-status').hidden=!dataOperationBusy;
  $('data-operation-message').textContent=t('storage.processing');
  for(const id of ['storage-directory','import-history','reveal'])$(id).disabled=dataOperationBusy||updateInstalling()||(id==='reveal'&&!!data?.demo);
  $('takeover').disabled=dataOperationBusy||!data?.capture?.listening||!!data?.capture?.permission_needed;
  renderUpdateState();
}
window.receiveDataBusy=busy=>{
  dataOperationBusy=!!busy;
  renderDataOperation();
};
let historyPage=0,calendarLayout='',historySignature='';
let calendarCells=new Map();
const H=ClickPulseHistory;
const titles={overview:'page.overview',history:'page.history',keys:'page.keys',share:'page.share',leaderboard:'page.leaderboard',settings:'page.settings',about:'page.about'};
const sportView=typeof ClickPulseSport==='undefined'?null:ClickPulseSport.createView({document,window,translate:t,formatSpeed:value=>I.decimal(value,1),send});
window.receiveSport=sample=>sportView?.receive(recordingPaused===null?sample:{...sample,paused:recordingPaused});
window.receivePaused=paused=>{
  const changed=recordingPaused!==paused;recordingPaused=paused;
  if(miniData)miniData={...miniData,paused};
  if(data){data={...data,paused};renderRecordingState();}
  if(window.presentationView?.compact&&miniData)window.presentationStats?.(miniData);
  else if(data)window.presentationStats?.(data);
  else{
    $('pause').textContent=t(paused?'action.resume':'action.pause');
    window.presentationRecordingState?.({paused,capture:{listening:!paused}});
  }
  if(changed)sportView?.setPaused(paused);
};
window.updateSportActivity=()=>sportView?.sync(window.presentationView);
function updateHeading(){
  $('page-title').textContent=t(titles[page]);
  $('page-description').hidden=page==='settings';
  $('page-description').textContent=page==='settings'?'':t(titles[page]+'.description');
}
window.setInterfaceLanguage=(locale,preference)=>{
  $('language-select').value=preference||'system';
  Dropdowns.sync('language-select');
  if(I.locale===locale)return;
  I.setLocale(locale);I.apply(document);updateHeading();renderDataOperation();
  if(updateCompleteNotice&&!updateCompleteOverlay.hidden)renderUpdateComplete(updateCompleteNotice);
  buildRoleOptions($('leaderboard-role'),$('leaderboard-role').value);buildRoleOptions($('leaderboard-role-edit'),leaderboardState.profile?.role||$('leaderboard-role-edit').value);renderLeaderboard();
  renderTimeZoneOptions();Dropdowns.syncAll();
  calendarLayout='';historySignature='';
  sportView?.render();renderShareCard();
};
let timezoneNames=[],timezoneChoicesSignature='';
function renderTimeZoneOptions(){
  const select=$('timezone-select'),value=window.presentationView?.timezone||'system';
  const options=['system',...timezoneNames].map(value=>{
    const option=document.createElement('option');option.value=value;
    option.textContent=value==='system'?t('settings.timezone_system'):value.replace(/_/g,' ');return option;
  });
  select.replaceChildren(...options);select.value=value;Dropdowns.sync('timezone-select');
}
window.setTimeZoneChoices=names=>{
  const signature=JSON.stringify(names);if(signature===timezoneChoicesSignature)return;timezoneChoicesSignature=signature;
  timezoneNames=names.filter(name=>{try{new Intl.DateTimeFormat('en',{timeZone:name});return true;}catch{return false;}});
  renderTimeZoneOptions();
};
window.setInterfaceTimeZone=value=>{
  try{
    if(I.setTimeZone(value)){renderSignatures.clear();calendarLayout='';historySignature='';}
    $('timezone-select').value=value;Dropdowns.sync('timezone-select');renderShareCard();return true;
  }catch{window.toast(t('settings.timezone_unavailable'));return false;}
};
let shareSettings=ClickPulseShare.normalizeSettings(),shareDay='',sharePeriod='day',shareFollowsToday=true,shareExportBusy=false;
const shareControlIds={show_keyboard:'share-keyboard',show_mouse:'share-mouse',show_peak:'share-peak',show_qr:'share-qr',show_brand:'share-brand',privacy:'share-privacy'};
function shareCopy(){
  const time=value=>I.date(value,{hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  return {number:n,date:value=>I.day(value,{year:'numeric',month:'long',day:'numeric'}),period_range:(start,end)=>I.day(start,{month:'short',day:'numeric'})+' – '+I.day(end,{month:'short',day:'numeric'}),period_signature:(days,avg)=>t('share.period_signature',{days,avg}),keyboard:t('common.keyboard'),mouse:t('common.mouse'),peak:(start,end)=>t('share.peak_value',{start:time(start),end:time(end)}),streak:t('share.streak'),days:count=>t('share.days',{count}),scan:t('share.scan'),local_only:t('share.local_only'),total_label:t('share.total_label'),private_total:t('share.private_total'),private_hint:t('share.private_hint'),live_signature:t('share.live_signature'),daily_signature:t('share.daily_signature'),chart_title:t('share.chart_title'),yesterday:t('share.yesterday'),weekly:t('share.weekly'),aria:t('share.card_aria',{date:shareDay})};
}
function shareBounds(){
  const today=data&&data.now?data.now.slice(0,10):'';
  const first=(data&&data.history_days?data.history_days:[]).reduce((min,row)=>row.day<min?row.day:min,today);
  return {first,today};
}
// One dialog serves all desktop date fields. The opener owns its bounds and commit timing.
function createDatePicker(){
  const overlay=$('picker-overlay'),days=$('date-cal-grid'),months=$('date-cal-month-grid');
  let field=null,focusDay='',focusMonth='',monthMode=false,signature='';
  const clamp=(value,min,max)=>value<min?min:value>max?max:value;
  function shiftMonth(day,amount){
    const date=new Date(day.slice(0,7)+'-01T00:00:00Z');
    date.setUTCMonth(date.getUTCMonth()+amount);
    const start=date.toISOString().slice(0,10);
    date.setUTCMonth(date.getUTCMonth()+1,0);
    return start.slice(0,8)+String(Math.min(Number(day.slice(8)),date.getUTCDate())).padStart(2,'0');
  }
  function close(restore=true){
    if(!field)return;
    const trigger=field.trigger;
    field=null;overlay.hidden=true;trigger.setAttribute('aria-expanded','false');
    if(restore)trigger.focus();
  }
  function select(day){
    if(!field)return;
    const {first,today}=field.bounds();
    if(day<first||day>today)return;
    const commit=field.commit;
    close();commit(day);
  }
  function cell(className,text,label,enabled,focused){
    const button=document.createElement('button');button.type='button';button.className=className;
    button.textContent=text;button.setAttribute('role','gridcell');button.setAttribute('aria-label',label);
    if(!enabled)button.disabled=true;
    button.tabIndex=enabled&&focused?0:-1;
    return button;
  }
  function render(moveFocus=false){
    if(!field)return;
    const {first,today}=field.bounds(),selected=field.value();
    focusDay=clamp(focusDay,first,today);
    focusMonth=clamp(focusMonth,first.slice(0,7),today.slice(0,7));
    const month=focusDay.slice(0,7),year=focusMonth.slice(0,4);
    const activity=new Set(data.history_days.filter(row=>total(row.counts)>0).map(row=>row.day));
    const next=JSON.stringify([I.locale,first,today,selected,focusDay,focusMonth,monthMode,...activity]);
    if(!moveFocus&&signature===next)return;
    signature=next;
    const restore=moveFocus||days.contains?.(document.activeElement)||months.contains?.(document.activeElement);
    $('picker-title').textContent=t(field.title);
    $('picker-hint').textContent=t(field.hint||'calendar.activity_hint');
    $('picker-hint').hidden=monthMode;
    $('date-cal-nav').hidden=monthMode;$('date-cal-weekdays').hidden=monthMode;days.hidden=monthMode;
    $('date-cal-months').hidden=!monthMode;
    let focused;
    if(monthMode){
      $('date-cal-year-label').textContent=year;
      $('date-cal-year-prev').disabled=year<=first.slice(0,4);
      $('date-cal-year-next').disabled=year>=today.slice(0,4);
      const rows=[];
      for(let i=0;i<12;i++){
        if(i%4===0){const row=document.createElement('div');row.className='date-cal-row';row.setAttribute('role','row');rows.push(row);}
        const key=year+'-'+String(i+1).padStart(2,'0');
        const button=cell('date-cal-month',I.month(i+1),I.day(key+'-01',{year:'numeric',month:'long'}),key>=first.slice(0,7)&&key<=today.slice(0,7),key===focusMonth);
        button.dataset.month=key;
        if(key===selected.slice(0,7))button.setAttribute('aria-selected','true');
        if(key===focusMonth)focused=button;
        button.addEventListener('click',()=>{
          focusDay=clamp(key===month?focusDay:key===selected.slice(0,7)?selected:key+'-01',first,today);
          monthMode=false;render(true);
        });
        rows[rows.length-1].append(button);
      }
      months.replaceChildren(...rows);
    }else{
      $('date-cal-title').textContent=I.day(month+'-01',{year:'numeric',month:'long'});
      $('date-cal-prev').disabled=month<=first.slice(0,7);$('date-cal-next').disabled=month>=today.slice(0,7);
      $('date-cal-weekdays').replaceChildren(...I.weekdays().map(text=>{const span=document.createElement('span');span.textContent=text;return span;}));
      const rows=[],begin=H.addDays(month+'-01',-H.weekday(month+'-01'));
      for(let i=0;i<42;i++){
        if(i%7===0){const row=document.createElement('div');row.className='date-cal-row';row.setAttribute('role','row');rows.push(row);}
        const day=H.addDays(begin,i),active=activity.has(day);
        const label=I.day(day,{weekday:'long',year:'numeric',month:'long',day:'numeric'});
        const button=cell('date-cal-day',String(Number(day.slice(8))),active?label+' · '+t('calendar.active_day'):label,day>=first&&day<=today,day===focusDay);
        button.dataset.day=day;
        if(day.slice(0,7)!==month)button.className+=' outside';
        if(active)button.className+=' has-data';
        if(day===selected)button.setAttribute('aria-selected','true');
        if(day===today)button.setAttribute('aria-current','date');
        if(day===focusDay)focused=button;
        button.addEventListener('click',()=>select(day));rows[rows.length-1].append(button);
      }
      days.replaceChildren(...rows);
    }
    if(restore)focused?.focus();
  }
  function moveDay(day){
    const {first,today}=field.bounds();
    if(day<first||day>today)return;
    focusDay=day;focusMonth=day.slice(0,7);render(true);
  }
  function moveMonth(amount){
    const {first,today}=field.bounds();
    const key=shiftMonth(focusMonth+'-01',amount).slice(0,7);
    focusMonth=clamp(key,first.slice(0,7),today.slice(0,7));render(true);
  }
  function turnPage(amount){
    const {first,today}=field.bounds();
    moveDay(clamp(shiftMonth(focusDay,amount),first,today));
  }
  $('date-cal-title').addEventListener('click',()=>{monthMode=true;focusMonth=focusDay.slice(0,7);render(true);});
  $('date-cal-prev').addEventListener('click',()=>turnPage(-1));$('date-cal-next').addEventListener('click',()=>turnPage(1));
  $('date-cal-year-prev').addEventListener('click',()=>moveMonth(-12));$('date-cal-year-next').addEventListener('click',()=>moveMonth(12));
  months.addEventListener('keydown',event=>{
    const amount={ArrowLeft:-1,ArrowRight:1,ArrowUp:-4,ArrowDown:4,PageUp:-12,PageDown:12}[event.key];
    if(amount){event.preventDefault();moveMonth(amount);}
  });
  days.addEventListener('keydown',event=>{
    const delta={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7,Home:-H.weekday(focusDay),End:6-H.weekday(focusDay)}[event.key];
    if(delta!==undefined){event.preventDefault();moveDay(H.addDays(focusDay,delta));}
    else if(event.key==='PageUp'||event.key==='PageDown'){event.preventDefault();moveDay(shiftMonth(focusDay,event.key==='PageUp'?-1:1));}
  });
  $('picker-close').addEventListener('click',()=>close());$('picker-cancel').addEventListener('click',()=>close());
  $('picker-today').addEventListener('click',()=>{if(field)select(field.bounds().today);});
  overlay.addEventListener('click',event=>{if(event.target===overlay)close();});
  overlay.addEventListener('keydown',event=>{
    if(event.key==='Escape'){event.preventDefault();close();}
    if(event.key!=='Tab')return;
    const first=$('picker-close'),last=$('picker-today');
    if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
    if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
  });
  function bind(options){
    const {trigger}=options;
    trigger.setAttribute('aria-haspopup','dialog');trigger.setAttribute('aria-controls',overlay.id);trigger.setAttribute('aria-expanded','false');
    trigger.addEventListener('click',()=>{
      if(!data||!options.value())return;
      close(false);Dropdowns.closeAll();field=options;
      focusDay=field.value();focusMonth=focusDay.slice(0,7);monthMode=false;
      overlay.hidden=false;trigger.setAttribute('aria-expanded','true');render(true);
    });
  }
  return {bind,close,refresh:render};
}
const datePicker=createDatePicker();
window.ClickPulseDatePicker=datePicker;
datePicker.bind({trigger:$('share-date-trigger'),title:'share.date',hint:'share.date_hint',value:()=>shareDay,bounds:shareBounds,
  commit(day){shareDay=day;shareFollowsToday=day===shareBounds().today;renderShareCard();}});
function updateShareDates(){
  const {first,today}=shareBounds();
  if(!shareDay||shareDay<first||shareDay>today)shareFollowsToday=true;
  if(shareFollowsToday)shareDay=today;
  const dateText=I.day(shareDay,{year:'numeric',month:'long',day:'numeric'});
  const label=shareFollowsToday?`${t('metric.today')} · ${dateText}`:dateText,value=$('share-date-value'),trigger=$('share-date-trigger');
  if(value.textContent!==label)value.textContent=label;
  trigger.setAttribute('aria-label',`${t('share.date')}: ${label}`);
  trigger.title=label;
  $('share-today').setAttribute('aria-pressed',String(shareFollowsToday));
}
function syncShareControls(){
  $('share-period').value=sharePeriod;Dropdowns.sync('share-period');
  $('share-theme').value=shareSettings.theme;Dropdowns.sync('share-theme');
  for(const [key,id] of Object.entries(shareControlIds))$(id).checked=shareSettings[key];
  for(const button of document.querySelectorAll('[data-share-ratio]'))button.classList.toggle('selected',button.dataset.shareRatio===shareSettings.ratio);
  $('share-preview-frame').dataset.ratio=shareSettings.ratio;
}
function renderShareCard(){
  if(!data)return;updateShareDates();syncShareControls();
  const model=sharePeriod==='day'?ClickPulseShare.build(data,shareDay):ClickPulseShare.buildPeriod(data,sharePeriod,shareDay),svg=ClickPulseShare.render(model,shareSettings,shareCopy());
  $('share-preview-description').textContent=t(model.total?'share.preview_description':'share.no_data');
  $('share-preview').innerHTML=svg;$('share-preview').setAttribute('aria-label',t('share.card_aria',{date:shareDay}));
}
function saveShareSettings(){
  shareSettings=ClickPulseShare.normalizeSettings(shareSettings);syncShareControls();renderShareCard();send('share_preferences',{settings:shareSettings});
}
window.receiveSharePreferences=settings=>{shareSettings=ClickPulseShare.normalizeSettings(settings);renderShareCard();};
window.receiveShareExport=result=>{
  shareExportBusy=false;$('share-copy').disabled=false;$('share-save').disabled=false;
  if(result.status==='saved')window.toast(t('share.saved'));else if(result.status==='copied')window.toast(t('share.copied'));else if(result.status==='error')window.toast(t('share.export_failed'));
};
async function exportShare(action){
  if(shareExportBusy||!data)return;shareExportBusy=true;$('share-copy').disabled=true;$('share-save').disabled=true;
  try{const model=sharePeriod==='day'?ClickPulseShare.build(data,shareDay):ClickPulseShare.buildPeriod(data,sharePeriod,shareDay),svg=ClickPulseShare.render(model,shareSettings,shareCopy()),png_base64=await ClickPulseShare.toPng(svg,shareSettings.ratio);send(action,{png_base64,...(action==='save_share'?{filename:`ClickPulse-${model.day}.png`}:{})});}
  catch(error){console.error('Share card export failed:',error);window.receiveShareExport({status:'error'});}
}
$('share-period').addEventListener('change',event=>{sharePeriod=event.target.value;renderShareCard();});
$('share-today').addEventListener('click',()=>{shareFollowsToday=true;renderShareCard();});
$('share-theme').addEventListener('change',event=>{shareSettings.theme=event.target.value;saveShareSettings();});
for(const button of document.querySelectorAll('[data-share-ratio]'))button.addEventListener('click',()=>{shareSettings.ratio=button.dataset.shareRatio;saveShareSettings();});
for(const [key,id] of Object.entries(shareControlIds))$(id).addEventListener('change',event=>{shareSettings[key]=event.target.checked;saveShareSettings();});
$('share-copy').addEventListener('click',()=>exportShare('copy_share'));
$('share-save').addEventListener('click',()=>exportShare('save_share'));
$('timezone-select').addEventListener('change',event=>send('timezone',{timezone:event.target.value}));
$('language-select').addEventListener('change',event=>send('language',{language:event.target.value}));
$('theme-select').addEventListener('change',event=>send('theme',{theme:event.target.value}));
const K=ClickPulseKeyboard;
const onWindows=window.clickpulsePlatform==='windows',onLinux=window.clickpulsePlatform==='linux';
const keyboardCells=new Map();
let keyboardLayoutSignature='';
let keyboardView='layout',keyboardDistribution=null;
const keyboardBlocks=new Map();
function updateKeyboardView(){
  const blocks=keyboardView==='treemap';
  $('keyboard-layout').parentElement.hidden=blocks;
  $('keyboard-treemap').hidden=!blocks;
  $('keyboard-view-toggle').setAttribute('aria-pressed',String(blocks));
  $('keyboard-blocks-icon').hidden=blocks;$('keyboard-layout-icon').hidden=!blocks;
  for(const [id,key]of [['keyboard-view-label',blocks?'keys.show_layout':'keys.show_treemap'],['keyboard-description',blocks?'keys.treemap_description':'keys.description']]){
    $(id).dataset.i18n=key;$(id).textContent=t(key);
  }
}
$('keyboard-view-toggle').addEventListener('click',()=>{
  keyboardView=keyboardView==='layout'?'treemap':'layout';updateKeyboardView();
  if(data)renderKeyboard();
  const target=keyboardView==='treemap'?$('keyboard-treemap'):$('keyboard-layout');
  target.classList.toggle('keyboard-view-enter',false);void target.offsetWidth;target.classList.toggle('keyboard-view-enter',true);
});
if(typeof ResizeObserver==='function')new ResizeObserver(()=>{
  if(page==='keys'&&keyboardView==='treemap'&&!window.presentationView?.compact&&keyboardDistribution)renderKeyboardTreemap(keyboardDistribution);
}).observe($('keyboard-treemap'));
const renderSignatures=new Map();
const firstChartRender=new WeakSet();
const metricValues=new Map();
let lastMetricPulse=0;
function animateChartOnce(container){
  if(firstChartRender.has(container))return;
  firstChartRender.add(container);container.classList.toggle('chart-enter',true);
  container.addEventListener('animationend',()=>container.classList.toggle('chart-enter',false),{once:true});
}
function updateMetric(key,counts){
  const value=total(counts),previous=metricValues.get(key),node=$(key);
  setSelectableText(node,n(value));
  const now=Date.now();
  if(key==='today'&&previous!==undefined&&value>previous&&now-lastMetricPulse>6000){
    const target=node.closest?.('.metric')||node;target.classList.toggle('data-pulse',false);void target.offsetWidth;target.classList.toggle('data-pulse',true);lastMetricPulse=now;
  }
  metricValues.set(key,value);
}
window.setInterfaceTheme=name=>{
  const next=T.get(name).name;$('theme-select').value=next;Dropdowns.sync('theme-select');
  if(next===currentTheme)return;
  currentTheme=next;T.apply(document.documentElement,currentTheme);
  renderSignatures.clear();historySignature='';
};
function renderChanged(name,values,render){
  const signature=JSON.stringify([I.locale,currentTheme,values]);
  if(renderSignatures.get(name)===signature)return;
  render();renderSignatures.set(name,signature);
}
const settingsLinks=[...document.querySelectorAll('[data-settings-section]')];
let settingsSection='personalization-settings';
function syncSettingsNavigation(){
  $('settings-subnav').hidden=page!=='settings';
  $('settings-nav').setAttribute('aria-expanded',String(page==='settings'));
  for(const link of settingsLinks)link.hidden=$(link.dataset.settingsSection).hidden;
  if(!settingsLinks.some(link=>!link.hidden&&link.dataset.settingsSection===settingsSection))
    settingsSection=settingsLinks.find(link=>!link.hidden)?.dataset.settingsSection;
  for(const link of settingsLinks){
    const active=link.dataset.settingsSection===settingsSection;
    link.classList.toggle('current-section',active);
    link.setAttribute('aria-current',active?'location':'false');
  }
}
for(const link of settingsLinks)link.addEventListener('click',()=>{
  const target=$(link.dataset.settingsSection);
  if(page!=='settings'||target.hidden)return;
  Dropdowns.closeAll();settingsSection=link.dataset.settingsSection;syncSettingsNavigation();
  target.focus({preventScroll:true});
  target.scrollIntoView({block:'start',behavior:window.matchMedia?.('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
});
const pageButtons=document.querySelectorAll('nav button[data-page]');
for(const button of pageButtons)button.addEventListener('click',()=>{
  Dropdowns.closeAll();datePicker.close(false);
  const previousPage=page;page=button.dataset.page;
  for(const item of pageButtons){
    item.classList.toggle('selected',item===button);
    item.setAttribute('aria-current',item===button?'page':'false');
  }
  document.querySelectorAll('.page').forEach(el=>el.hidden=el.id!==page);
  if(page!==previousPage){const incoming=$(page);incoming.classList.toggle('page-enter',false);void incoming.offsetWidth;incoming.classList.toggle('page-enter',true);}
  updateHeading();syncSettingsNavigation();
  document.querySelector('main').scrollTop=0;
  window.updateSportActivity();
  if(page==='leaderboard')requestLeaderboard(false);
  if(data)window.receive(data);
});
const trendFilter=createDateFilter('trend','14'),calendarFilter=createDateFilter('calendar','all'),historyFilter=createDateFilter('history','all');
$('pause').addEventListener('click',()=>send('pause'));
for(const id of ['permission','settings-permission'])$(id).addEventListener('click',()=>send('permission'));
$('storage-directory').addEventListener('click',()=>send('storage_directory'));
$('import-history').addEventListener('click',()=>send('import_history'));
$('reveal').addEventListener('click',()=>send('reveal'));
$('history-prev').addEventListener('click',()=>{historyPage--;if(data)renderHistory()});
$('history-next').addEventListener('click',()=>{historyPage++;if(data)renderHistory()});
window.toast=(message,duration=4500)=>{$('toast').textContent=message;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,duration)};
window.failure=message=>{
  sportView?.receive({available:false});
  $('error-banner').hidden=false;$('error-banner').textContent=message;$('status').className='status error';$('status').lastElementChild.textContent=t('status.unavailable');
  const failed=snapshot=>({...snapshot,capture:{...snapshot.capture,listening:false,error:message,error_code:'error.stats'}});
  if(data)data=failed(data);
  if(miniData)miniData=failed(miniData);
  const current=window.presentationView?.compact?(miniData||data):data;
  if(current){
    window.presentationStats?.(current);
  }else{
    $('mini-status').textContent=t('status.unavailable');$('mini-status').classList.toggle('error',true);
  }
};
window.receiveMini=snapshot=>{
  if(!window.presentationView?.compact||snapshot.timezone!==(window.presentationView?.timezone||'system'))return;
  miniData=recordingPaused===null?snapshot:{...snapshot,paused:recordingPaused};
  window.presentationStats?.(miniData);
};
window.renderMiniSnapshot=()=>{
  if(miniData&&miniData.timezone===(window.presentationView?.timezone||'system'))window.presentationStats?.(miniData);
};
window.receive=snapshot=>{
  if(snapshot.timezone && snapshot.timezone!==(window.presentationView?.timezone||'system'))return;
  if(!window.setInterfaceTimeZone(snapshot.timezone||window.presentationView?.timezone||'system'))return;
  data=recordingPaused===null?snapshot:{...snapshot,paused:recordingPaused};
  window.presentationStats?.(data);
  if(window.presentationView?.compact){miniData={...data,timezone:data.timezone||'system'};return;}
  const now=new Date(data.now);$('date').textContent=I.date(now,{year:'numeric',month:'long',day:'numeric',weekday:'long'});
  const demo=!!data.demo;$('demo-badge').hidden=!demo;
  renderRecordingState();
  renderPermission();
  $('error-banner').hidden=!data.capture.error;
  if(data.capture.error)$('error-banner').textContent=t(data.capture.error_code||'error.recording');
  if(page==='settings')renderSettings();
  if(page==='overview'){
    for(const key of ['today','week','lifetime']){updateMetric(key,data[key]);setSelectableText($(key+'-detail'),`${t('common.keyboard')} ${n(data[key].keyboard)} / ${t('common.mouse')} ${n(data[key].mouse)}`);}
    $('legacy-note').textContent=t(data.source_mode?'metric.readonly':data.legacy_imported?'metric.imported':'metric.all');
    renderChanged('windows',data.windows,()=>$('windows').replaceChildren(...data.windows.map(w=>{
      const node=document.createElement('div');node.className='window';const count=document.createElement('strong'),label=document.createElement('span');count.textContent=(w.approximate?'≈ ':'')+n(total(w.counts));label.textContent=t('window.'+w.seconds);node.append(count,label);return node;
    })));
    renderChanged('hourly',data.hourly||[],()=>{renderHourly(data.hourly||[]);animateChartOnce($('hourly-chart'));});
    trendFilter.sync();
    const range=trendFilter.value, recent=['7','14','30','90'].includes(range);
    const source=recent?data.days.slice(-Number(range)):data.history_days;
    renderChanged('trend',[range,source,data.now.slice(0,10),recent?data.history_days.map(d=>d.day):null],()=>{
      const bounds=H.bounds(data.history_days,data.now.slice(0,10),range);
      const recorded=new Set(data.history_days.map(d=>d.day));
      const points=recent?source.map(d=>({...d,recorded:total(d.counts)>0||recorded.has(d.day)})):H.trend(H.calendarDays(source,bounds.start,bounds.end));
      $('trend-grouping').textContent=points[0]?.grouping?t(points[0].grouping==='week'?'history.weekly':'history.monthly'):'';
      renderTrend($('trend-chart'),points);animateChartOnce($('trend-chart'));
    });
    renderChanged('donut',data.lifetime,()=>{renderDonut(data.lifetime);animateChartOnce($('donut'));});
    calendarFilter.sync();
    renderChanged('calendar',[data.now.slice(0,10),calendarFilter.value,data.history_days],renderCalendar);
  }else if(page==='history'){
    historyFilter.sync();
    renderHistory();
  }else if(page==='keys'){
    renderChanged('keyboard',data.keyboard_stats||data.top_keys,renderKeyboard);
  }else if(page==='share'){
    renderShareCard();
  }
  datePicker.refresh();
  hudTooltip.sync();
};
function renderPermission(){
  if(onLinux)$('permission-reset').hidden=true;
  $('permission-banner').hidden=!data.capture.permission_needed;
  const needsMacUpdatePermission=updatedThisLaunch&&!onWindows&&!onLinux;
  $('permission-title').hidden=needsMacUpdatePermission;$('permission-updated-title').hidden=!needsMacUpdatePermission;
}
function renderRecordingState(){
  const demo=!!data.demo;
  const state=demo?'':data.capture.error?'error':data.paused?'paused':data.source_mode||data.capture.listening?'':'error';
  $('status').className='status '+state;$('status').lastElementChild.textContent=t(demo?'status.demo':data.capture.error?(data.source_mode?'status.read_error':'status.recording_error'):data.paused?'status.paused':data.source_mode?'status.updating':data.capture.listening?'status.recording':'status.permission');
  $('pause').textContent=t(data.source_mode?(data.paused?'action.resume_refresh':'action.pause_refresh'):(data.paused?'action.resume':'action.pause'));
}
function renderSettings(){
  $('permission-description').textContent=t(onLinux?(data.capture.listening&&!data.capture.permission_needed?'settings.authorized':'settings.permission_description'):onWindows?(data.capture.listening?'settings.windows_capture':'status.unavailable'):data.source_mode && !data.setup_pending?'settings.source_permission':data.capture.listening?'settings.authorized':'settings.permission_description');
  $('permission-row').hidden=onWindows || (!!data.source_mode && !data.setup_pending);
  $('permission-reset-settings').hidden=onLinux || $('permission-row').hidden || data.capture.listening;
  $('capture-settings').hidden=onWindows || (!!data.source_mode && !data.setup_pending);
  $('handoff-settings').hidden=!data.setup_pending;
  $('takeover').disabled=dataOperationBusy || !data.capture.listening || data.capture.permission_needed;
  $('handoff-description').textContent=t(data.capture.listening?'settings.takeover_ready':'settings.takeover_wait');
  $('autostart-row').hidden=data.auto_start_available!==true;
  $('autostart').checked=data.auto_start===true;
  setSelectableText($('db-path'),data.demo?t('demo.storage'):data.database_path);
  const storageMode=data.demo?'demo':data.database_mode||'custom';
  const storageDescriptions={default:'settings.storage_default',custom:'settings.storage_custom',source:'settings.storage_source',demo:'settings.storage_demo'};
  $('db-description').textContent=t(storageMode==='default'?'storage.directory_description':storageDescriptions[storageMode]||storageDescriptions.custom);
  $('storage-directory').hidden=storageMode!=='default';
  $('import-history-row').hidden=storageMode!=='default';
  $('reveal').disabled=!!data.demo||dataOperationBusy;
  syncSettingsNavigation();
}
const svgNode=(tag,attrs={})=>{const node=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const[key,value]of Object.entries(attrs))node.setAttribute(key,String(value));return node};
const svgText=(text,x,y,attrs={})=>{const el=svgNode('text',{x,y,...attrs});el.textContent=text;return el};
let hourlyNodes=null;
function renderHourly(hours){
  const container=$('hourly-chart'),keys=hours.map((h,i)=>i?h.start_ms:h.end_ms-3600000).join(','),
    counts=hours.reduce((sum,h)=>({keyboard:sum.keyboard+h.counts.keyboard,mouse:sum.mouse+h.counts.mouse}),{keyboard:0,mouse:0}),
    approximate=hours.some(h=>h.approximate),{ceiling,ticks}=H.countScale(Math.max(0,...hours.map(h=>total(h.counts))));
  const formatRange=h=>I.date(h.start_ms,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZoneName:'short'})+' — '+I.date(h.end_ms,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZoneName:'short'});
  const description=h=>t('chart.tooltip',{period:formatRange(h),keyboard:(h.approximate?'≈ ':'')+n(h.counts.keyboard),mouse:(h.approximate?'≈ ':'')+n(h.counts.mouse)});
  setSelectableText($('hourly-total'),(approximate?'≈ ':'')+n(total(counts)));
  $('hourly-total').setAttribute('aria-label',t('chart.hourly_total',{count:(approximate?'≈ ':'')+n(total(counts))}));
  setSelectableText($('hourly-range'),hours.length?formatRange({start_ms:hours[0].start_ms,end_ms:hours[hours.length-1].end_ms}):'');
  if(!hourlyNodes||hourlyNodes.keys!==keys){
    const focused=document.activeElement?.dataset.hour;
    const plot=document.createElement('div'),yAxis=document.createElement('div'),xAxis=document.createElement('div'),empty=document.createElement('div');
    plot.className='hourly-plot';yAxis.className='trend-y-axis';xAxis.className='trend-x-axis';empty.className='empty-label';
    const slots=hours.map((h,i)=>{
      const node=document.createElement('div'),keyboard=document.createElement('span'),mouse=document.createElement('span');
      node.className='hourly-slot';node.tabIndex=0;node.dataset.hour=String(i?h.start_ms:h.end_ms-3600000);node.setAttribute('role','img');
      keyboard.className='hourly-keyboard';mouse.className='hourly-mouse';node.append(keyboard,mouse);
      for(const event of ['mouseenter','focus'])node.addEventListener(event,()=>{hourlyNodes.active=node.dataset.hour;updateHourlyDetail();});
      node.addEventListener('keydown',event=>{
        const direction=event.key==='ArrowRight'?1:event.key==='ArrowLeft'?-1:0;
        const next=event.key==='Home'?0:event.key==='End'?hours.length-1:Math.max(0,Math.min(hours.length-1,i+direction));
        if(direction||event.key==='Home'||event.key==='End'){event.preventDefault();hourlyNodes.slots[next].node.focus();}
      });
      plot.append(node);return {node,keyboard,mouse};
    });
    plot.addEventListener('mouseleave',()=>{if(!slots.some(slot=>slot.node===document.activeElement)){hourlyNodes.active=null;updateHourlyDetail();}});
    container.replaceChildren(plot,yAxis,xAxis,empty);hourlyNodes={keys,plot,yAxis,xAxis,empty,slots,active:focused};
    slots.find(slot=>slot.node.dataset.hour===focused)?.node.focus();
  }
  const chart=hourlyNodes;
  chart.hours=hours;chart.description=description;
  container.style.setProperty('--trend-gutter',Math.max(56,...ticks.map(value=>n(value).length*6+12))+'px');
  chart.plot.style.gridTemplateColumns=`repeat(${Math.max(1,hours.length)},minmax(0,1fr))`;
  chart.yAxis.replaceChildren(...ticks.map(value=>{
    const label=document.createElement('span');label.textContent=n(value);label.style.top=(1-value/ceiling)*100+'%';return label;
  }));
  chart.plot.style.setProperty('--hourly-grid-step',100/(ticks.length-1)+'%');
  chart.slots.forEach(({node,keyboard,mouse},i)=>{
    const h=hours[i];node.dataset.tooltip=description(h);node.setAttribute('aria-label',node.dataset.tooltip);
    keyboard.style.height=h.counts.keyboard/ceiling*100+'%';mouse.style.height=h.counts.mouse/ceiling*100+'%';
    node.classList.toggle('partial',h.end_ms-h.start_ms<3600000);
  });
  chart.xAxis.replaceChildren(...H.trendLabelIndices(hours.length).map(i=>{
    const h=hours[i],label=document.createElement('span'),time=document.createElement('span'),date=document.createElement('small');
    label.className='trend-date';label.style.left=(i+.5)/hours.length*100+'%';
    time.textContent=I.date(h.start_ms,{hour:'2-digit',minute:'2-digit',hourCycle:'h23'});date.textContent=I.date(h.start_ms,{month:'short',day:'numeric'});label.append(time,date);return label;
  }));
  chart.empty.hidden=hours.some(h=>total(h.counts)>0);chart.empty.textContent=t('common.empty');
  chart.defaultDescription=t('chart.hourly_hint');updateHourlyDetail();
}
function updateHourlyDetail(){
  if(!hourlyNodes?.hours)return;
  const chart=hourlyNodes,index=chart.slots.findIndex(slot=>slot.node.dataset.hour===chart.active);
  chart.slots.forEach((slot,i)=>{slot.node.classList.toggle('active',i===index);slot.node.tabIndex=i===(index>=0?index:chart.slots.length-1)?0:-1;});
  setSelectableText($('hourly-detail'),index>=0?chart.description(chart.hours[index]):chart.defaultDescription);
}
function renderTrend(container,days){
  const focused=container.contains?.(document.activeElement)?document.activeElement.dataset.chartPoint:null;
  const svg=svgNode('svg',{viewBox:'0 0 600 132',preserveAspectRatio:'none',class:'trend-plot',role:'group','data-chart-group':'trend','aria-label':t('chart.aria')});
  let restore=null;
  const {ceiling,ticks}=H.countScale(Math.max(0,...days.map(d=>total(d.counts))));
  const yAxis=document.createElement('div'),xAxis=document.createElement('div');
  yAxis.className='trend-y-axis';xAxis.className='trend-x-axis';
  container.style.setProperty('--trend-gutter',Math.max(56,...ticks.map(value=>n(value).length*6+12))+'px');
  for(const value of ticks){
    const fraction=1-value/ceiling,y=fraction*132;
    svg.append(svgNode('line',{x1:0,x2:600,y1:y,y2:y,stroke:'var(--line)','stroke-width':1,'vector-effect':'non-scaling-stroke'}));
    const label=document.createElement('span');label.textContent=n(value);label.style.top=fraction*100+'%';yAxis.append(label);
  }
  const width=600/Math.max(1,days.length),barWidth=Math.min(18,width*.62),hitWidth=Math.min(36,width),palette=T.get(currentTheme);
  days.forEach((d,i)=>{const x=i*width+(width-barWidth)/2,kh=d.counts.keyboard/ceiling*132,mh=d.counts.mouse/ceiling*132;
    const period=d.start?I.day(d.start)+' — '+I.day(d.end):I.day(d.day);
    for(const[color,y,height]of [[palette.accent,132-kh,kh],[palette.mouse,132-kh-mh,mh]])svg.append(svgNode('rect',{x,y,width:barWidth,height,rx:1.4,fill:color,'aria-hidden':'true'}));
    const text=d.recorded===false?period+' · '+t('common.empty'):t('chart.tooltip',{period,keyboard:n(d.counts.keyboard),mouse:n(d.counts.mouse)});
    const hit=svgNode('rect',{class:'trend-hit',x:i*width+(width-hitWidth)/2,y:0,width:hitWidth,height:132,role:'img',tabindex:i===0?0:-1,'data-chart-point':d.day,'data-tooltip':text,'aria-label':text});
    svg.append(hit);if(d.day===focused)restore=hit;
  });
  const multipleYears=new Set(days.map(d=>(d.start||d.day).slice(0,4))).size>1;
  for(const i of H.trendLabelIndices(days.length)){
    const d=days[i],date=d.start||d.day,monthly=d.grouping==='month',label=document.createElement('span');
    label.className='trend-date'+(days.length>1&&i===0?' first':days.length>1&&i===days.length-1?' last':'');
    label.style.left=(i+.5)/days.length*100+'%';
    const primary=document.createElement('span');primary.textContent=I.day(date,monthly?{month:'short'}:{month:'short',day:'numeric'});label.append(primary);
    if(monthly||multipleYears){const year=document.createElement('small');year.textContent=I.day(date,{year:'numeric'});label.append(year)}
    xAxis.append(label);
  }
  container.replaceChildren(svg,yAxis,xAxis);restore?.focus({preventScroll:true});
  if(!days.some(d=>total(d.counts)>0)){const label=document.createElement('div');label.className='empty-label';label.textContent=t('common.empty');container.append(label)}
}
function renderDonut(counts){
  const all=total(counts),ratio=all?counts.keyboard/all:0,circ=2*Math.PI*51,svg=svgNode('svg',{viewBox:'0 0 170 170',role:'img','aria-label':t('chart.mix_aria',{keyboard:I.percent(ratio,0),mouse:I.percent(1-ratio,0)})});
  const palette=T.get(currentTheme);
  svg.append(svgNode('circle',{cx:85,cy:85,r:51,fill:'none',stroke:all?palette.mouse:'#e9eff9','stroke-width':13}));
  if(all)svg.append(svgNode('circle',{cx:85,cy:85,r:51,fill:'none',stroke:palette.accent,'stroke-width':13,'stroke-dasharray':`${ratio*circ} ${circ}` ,transform:'rotate(-90 85 85)'}));
  svg.append(svgText(all?I.percent(ratio,0):'—',85,85,{'text-anchor':'middle',style:'font-size:26px;fill:var(--accent-strong);letter-spacing:-1px'}),svgText(t('chart.keyboard_share'),85,106,{'text-anchor':'middle',style:'font-size:10px;fill:#7c94b5'}));
  $('donut').replaceChildren(svg);$('composition-legend').replaceChildren(...[[t('common.keyboard'),counts.keyboard,'keyboard-dot'],[t('common.mouse'),counts.mouse,'mouse-dot']].map(([label,value,cls])=>{const node=document.createElement('div'),count=document.createElement('strong'),dot=document.createElement('i');count.textContent=n(value);dot.className=cls;dot.style.marginLeft='0';node.append(count,dot,' '+label);return node}));
}
function createDateFilter(name,initial){
  const select=$(name+'-range-select'),editor=$(name+'-dates');
  let value=initial,optionsKey='',editing=false;
  let draft=null;
  function limits(){
    const today=data.now.slice(0,10),recent=H.addDays(today,-89),first=data.history_days[0]?.day;
    return {first:first&&first<recent?first:recent,today};
  }
  function dateField(endpoint,key){
    const label=document.createElement('label'),caption=document.createElement('span'),trigger=document.createElement('button'),text=document.createElement('span');
    caption.dataset.i18n=key;caption.textContent=t(key);
    trigger.type='button';trigger.className='date-trigger';trigger.id=name+'-'+endpoint;
    if(endpoint==='end'){label.setAttribute('aria-live','polite');label.setAttribute('aria-atomic','true');}
    trigger.append(text);label.append(caption,trigger);editor.append(label);
    datePicker.bind({trigger,title:key,value:()=>draft?.[endpoint],
      bounds:()=>endpoint==='end'?{first:draft.start,today:limits().today}:limits(),
      commit(day){draft[endpoint]=day;syncDraft();}});
    return trigger;
  }
  const start=dateField('start','chart.from'),end=dateField('end','chart.to');
  function syncDraft(){
    const {first,today}=limits();
    draft.start=draft.start<first?first:draft.start>today?today:draft.start;
    draft.end=draft.end<draft.start?draft.start:draft.end>today?today:draft.end;
    for(const [trigger,day,key] of [[start,draft.start,'chart.from'],[end,draft.end,'chart.to']]){
      const value=I.day(day,{year:'numeric',month:'short',day:'numeric'});
      if(trigger.firstElementChild.textContent!==value)trigger.firstElementChild.textContent=value;
      trigger.setAttribute('aria-label',t(key)+': '+value);
    }
  }
  function button(type,key){
    const el=document.createElement('button');el.type=type;el.className='button';el.dataset.i18n=key;el.textContent=t(key);editor.append(el);return el;
  }
  button('submit','chart.apply');
  const cancel=button('button','action.cancel');
  function close(){draft=null;editor.hidden=true;editing=false;optionsKey='';sync();$(select.id+'-trigger')?.focus();}
  function commit(next){
    value=next;draft=null;optionsKey='';editing=false;editor.hidden=true;if(name==='history')historyPage=0;
    window.receive(data);
  }
  select.addEventListener('change',()=>{
    if(!data)return;
    if(select.value==='custom'){
      draft=H.bounds(data.history_days,data.now.slice(0,10),value);
      syncDraft();editor.hidden=false;editing=true;
      select.value='custom';Dropdowns.sync(select);
      // The dropdown restores its trigger after committing a pointer selection.
      Promise.resolve().then(()=>{if(!editor.hidden)start.focus();});
    }else if(select.value==='applied')close();else commit(select.value);
  });
  editor.addEventListener('submit',event=>{
    event.preventDefault();if(!draft)return;
    syncDraft();commit({...draft});close();
  });
  cancel.addEventListener('click',close);
  editor.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();close();}});
  function sync(){
    if(draft)syncDraft();
    const years=H.years(data.history_days),custom=typeof value==='object';
    if(!custom&&/^\d{4}$/.test(value)&&!years.includes(value))value=initial;
    const key=JSON.stringify([I.locale,years,value,custom?data.now.slice(0,10):null]);if(key===optionsKey)return;
    optionsKey=key;
    const quick=(name==='trend'?['7','14','30','90']:name==='calendar'?['30','90']:['7','30','90']).map(days=>[days,t('common.days',{count:n(Number(days))})]);
    const options=name==='trend'?quick:[['all',t('common.all_history')],...quick,...years.map(year=>[year,t('common.year',{year})])];
    if(custom){const bounds=H.bounds(data.history_days,data.now.slice(0,10),value);options.push(['applied',I.day(bounds.start)+' — '+I.day(bounds.end)]);}
    options.push(['custom',t('chart.custom')]);
    select.replaceChildren(...options.map(([id,text])=>{const option=document.createElement('option');option.value=id;option.textContent=text;return option;}));
    select.value=editing?'custom':custom?'applied':value;Dropdowns.sync(select);
  }
  return {get value(){return value;},sync};
}
function renderCalendar(){
  const today=data.now.split('T')[0],bounds=H.bounds(data.history_days,today,calendarFilter.value);
  const days=H.calendarDays(data.history_days,bounds.start,bounds.end);
  const sections=H.sections(days),layout=I.locale+':'+bounds.start+':'+bounds.end;
  if(calendarLayout!==layout){
    const focused=$('heatmap').contains?.(document.activeElement)?document.activeElement.dataset.day:null;
    $('heatmap').dataset.chartGroup='calendar';calendarCells=new Map();
    $('heatmap').replaceChildren(...sections.map(section=>{
      const block=document.createElement('div');block.className='calendar-year';
      const label=document.createElement('div');label.className='calendar-year-label';
      const year=document.createElement('strong');year.textContent=t('common.year',{year:section.year});
      const period=document.createElement('span');period.textContent=I.day(section.days[0].day,{month:'short',day:'numeric'})+' — '+I.day(section.days[section.days.length-1].day,{month:'short',day:'numeric'});label.append(year,period);
      const months=document.createElement('div');months.className='calendar-months';
      const body=document.createElement('div');body.className='calendar-body';
      const weekdays=document.createElement('div');weekdays.className='calendar-weekdays';
      for(const text of I.weekdays().map((day,index)=>index%2===0?day:'')){const el=document.createElement('span');el.textContent=text;weekdays.append(el)}
      const grid=document.createElement('div');grid.className='heatmap';
      const first=section.days[0].day,padding=H.weekday(first);
      for(let i=0;i<padding;i++){const cell=document.createElement('div');cell.className='heat-cell blank';grid.append(cell)}
      let previousMonth='';
      for(const d of section.days){
        const month=d.day.slice(5,7);
        if(month!==previousMonth){const el=document.createElement('span');el.textContent=I.month(month);el.style.left=Math.floor((H.difference(first,d.day)+padding)/7)*15+'px';months.append(el);previousMonth=month}
        const cell=document.createElement('div');cell.dataset.day=d.day;cell.dataset.chartPoint=d.day;
        cell.tabIndex=calendarCells.size===0?0:-1;cell.setAttribute('role','img');grid.append(cell);calendarCells.set(d.day,cell);
      }
      body.append(weekdays,grid);block.append(label,months,body);return block;
    }));
    calendarLayout=layout;calendarCells.get(focused)?.focus({preventScroll:true});
  }
  const max=Math.max(1,...days.map(d=>total(d.counts)));
  for(const d of days){const cell=calendarCells.get(d.day),value=total(d.counts),level=value?Math.max(1,Math.ceil(value/max*4)):0;cell.className='heat-cell level-'+level+(d.day===today?' today':'');const tip=d.recorded?t('calendar.tooltip',{day:I.day(d.day),count:n(value),keyboard:n(d.counts.keyboard),mouse:n(d.counts.mouse)}):I.day(d.day)+' · '+t('common.empty');cell.dataset.tooltip=tip;cell.setAttribute('aria-label',tip);}
  $('active-days').textContent=t('calendar.recorded',{count:n(days.filter(d=>total(d.counts)>0).length)});
  const comparison=H.bookComparison(days.reduce((sum,d)=>sum+d.counts.keyboard,0)),aside=$('calendar-aside');
  aside.hidden=!comparison;
  if(comparison){
    const book=t('calendar.book_title');
    aside.textContent=comparison.opening?t('calendar.literary_opening'):t(comparison.copies===1?'calendar.literary_one':'calendar.literary',{count:n(comparison.copies),book});
    aside.dataset.tooltip=t('calendar.literary_basis',{book,characters:n(comparison.characters)});
  }else{aside.textContent='';aside.dataset.tooltip='';}
  $('calendar-range').textContent=t('calendar.period',{start:I.day(bounds.start),end:I.day(bounds.end),count:n(days.reduce((sum,d)=>sum+total(d.counts),0))});
}
function renderHistory(){
  const today=data.now.slice(0,10),bounds=H.bounds(data.history_days,today,historyFilter.value);
  const records=data.history_days.filter(d=>d.day>=bounds.start&&d.day<=bounds.end);
  const pagination=H.paginate(records,historyPage);historyPage=pagination.page;
  const signature=I.locale+':'+currentTheme+':'+bounds.start+':'+bounds.end+':'+historyPage+':'+today+':'+JSON.stringify(records);
  if(signature===historySignature)return;
  historySignature=signature;
  const days=H.calendarDays(records,bounds.start,bounds.end),trend=H.trend(days);
  const granularity=t(days.length>370?'history.monthly':days.length>90?'history.weekly':'history.daily');
  $('history-range').textContent=t('history.range',{start:I.day(bounds.start),end:I.day(bounds.end),grouping:granularity});
  const keyboard=records.reduce((sum,d)=>sum+d.counts.keyboard,0),mouse=records.reduce((sum,d)=>sum+d.counts.mouse,0);
  $('history-summary').textContent=t('history.summary',{days:n(pagination.total),count:n(keyboard+mouse),keyboard:n(keyboard),mouse:n(mouse)});
  renderTrend($('history-chart'),trend);
  const historyTable=$('history-table');
  historyTable.replaceChildren(...pagination.rows.map((d,i)=>{
    const tr=document.createElement('tr');tr.style.setProperty('--row-i',i);for(const value of [I.day(d.day),n(d.counts.keyboard),n(d.counts.mouse),n(total(d.counts))]){const td=document.createElement('td');td.textContent=value;tr.append(td)}return tr;
  }));
  historyTable.classList.toggle('history-table-enter',false);void historyTable.offsetWidth;historyTable.classList.toggle('history-table-enter',true);
  $('history-prev').disabled=historyPage===0;$('history-next').disabled=historyPage+1>=pagination.pages;
  $('history-page-info').textContent=pagination.total?t('history.pagination',{start:n(historyPage*30+1),end:n(Math.min((historyPage+1)*30,pagination.total)),count:n(pagination.total),page:n(historyPage+1),pages:n(pagination.pages)}):t('common.empty_history');
}
function renderKeyboard(){
  const stats=data.keyboard_stats||{physical:data.top_keys};
  const view=K.distribution(stats);
  keyboardDistribution=view;updateKeyboardView();
  $('keyboard-coverage').textContent=t('keys.coverage',{count:n(view.visibleRanked.length)});
  if(keyboardView==='treemap'){
    renderKeyboardTreemap(view);return;
  }
  const max=Math.max(1,...view.visibleRanked.map(k=>k.count));
  const signature=JSON.stringify([view.rows,view.numpadCluster,view.numpadGrid].map(group=>group.map(row=>row.map(key=>key.id))))+'|'+(view.numpadActive?1:0);
  if(keyboardLayoutSignature!==signature){
    keyboardCells.clear();keyboardLayoutSignature=signature;
    function createCell(key,className='keyboard-key'){
      const cell=document.createElement('div');cell.className=className;cell.style.setProperty('--key-width',key.width);cell.dataset.key=key.id;cell.tabIndex=0;cell.setAttribute('role','img');
      if(key.rowspan)cell.dataset.rowspan=key.rowspan;
      if(key.colspan)cell.dataset.colspan=key.colspan;
      const label=document.createElement('span');label.className='key-label';label.textContent=key.cap||key.label;
      const count=document.createElement('span');count.className='key-count';cell.append(label,count);
      keyboardCells.set(key.id,cell);return cell;
    }
    function renderRow(row,index){
      const arrowIds=['up','left','down','right'];
      const visible=row.filter(key=>!key.supplemental);
      if(!visible.length)return null;
      const arrows=visible.filter(key=>arrowIds.includes(key.id));
      const node=document.createElement('div');node.className='keyboard-row'+(index===0?' function-row':arrows.length?' modifier-row':'');
      let arrowCluster=null;
      for(const key of visible){
        if(arrowIds.includes(key.id)){
          if(!arrowCluster){
            arrowCluster=document.createElement('div');arrowCluster.className='keyboard-arrow-cluster';
            for(const id of arrowIds){const arrow=arrows.find(item=>item.id===id);if(arrow)arrowCluster.append(createCell(arrow));}
            node.append(arrowCluster);
          }
        }else node.append(createCell(key));
      }
      return node;
    }
    const main=document.createElement('div');main.className='keyboard-main';
    main.append(...view.rows.map((row,index)=>renderRow(row,index)).filter(Boolean));
    const numpad=document.createElement('div');numpad.className='keyboard-numpad';
    numpad.hidden=!view.numpadActive;
    if(view.numpadActive){
      const editing=document.createElement('div');editing.className='keyboard-editing';
      view.numpadCluster.forEach(row=>editing.append(renderRow(row,-1)));
      const grid=document.createElement('div');grid.className='numpad-grid';
      view.numpadGrid.flat().forEach(key=>grid.append(createCell(key)));
      numpad.append(editing,grid);
    }
    $('keyboard-layout').replaceChildren(main,numpad);
  }
  for(const key of [...view.rows.flat(),...view.numpadCluster.flat(),...view.numpadGrid.flat()]){
    const cell=keyboardCells.get(key.id);if(!cell)continue;
    const hex=keyColor(key.count,max);
    cell.style.setProperty('--key-bg',hex);cell.style.setProperty('--key-text',T.textFor(hex));
    const label=key.label;
    cell.firstElementChild.textContent=key.cap||label;
    cell.lastElementChild.textContent=K.compact(key.count);
    const detail=t('keys.tooltip',{key:label,count:n(key.count),percent:I.percent(view.total?key.count/view.total:0)});
    cell.dataset.tooltip=detail;cell.setAttribute('aria-label',detail);
  }
}
function keyColor(count,max){
  const intensity=count?Math.pow(Math.log1p(count)/Math.log1p(max),3):0;
  const palette=T.get(currentTheme),from=T.rgb(palette.empty),to=T.rgb(palette.full);
  return '#'+from.map((value,i)=>Math.round(value+(to[i]-value)*intensity).toString(16).padStart(2,'0')).join('');
}
function renderKeyboardTreemap(view){
  const container=$('keyboard-treemap'),width=container.clientWidth||640,height=container.clientHeight||279;
  const keys=view.visibleRanked,sum=keys.reduce((sum,key)=>sum+key.count,0),max=Math.max(1,...keys.map(key=>key.count));
  const signature=JSON.stringify(keys.map(key=>key.id).sort());
  if(container.dataset.keys!==signature){
    const active=new Set(keys.map(key=>key.id));
    for(const id of keyboardBlocks.keys())if(!active.has(id))keyboardBlocks.delete(id);
    container.dataset.keys=signature;
    container.replaceChildren(...keys.map(key=>{
      if(keyboardBlocks.has(key.id))return keyboardBlocks.get(key.id);
      const cell=document.createElement('div');cell.className='keyboard-block';cell.dataset.key=key.id;cell.tabIndex=0;cell.setAttribute('role','img');
      const surface=document.createElement('span');surface.className='keyboard-block-surface';
      const label=document.createElement('span');label.className='keyboard-block-label';label.textContent=key.label;surface.append(label);cell.append(surface);
      keyboardBlocks.set(key.id,cell);return cell;
    }));
    if(!keys.length){const empty=document.createElement('div');empty.className='empty-label';container.append(empty);}
  }
  if(!keys.length)container.firstElementChild.textContent=t('common.empty');
  for(const key of K.treemap(keys,width,height)){
    const cell=keyboardBlocks.get(key.id),color=keyColor(key.count,max);
    for(const [name,value]of [['left',key.x/width],['top',key.y/height],['width',key.w/width],['height',key.h/height]])cell.style[name]=value*100+'%';
    cell.style.setProperty('--block-gap',Math.min(.75,key.w*.1,key.h*.1)+'px');
    cell.style.setProperty('--block-font',Math.min(24,Math.max(11,Math.min(key.w,key.h)/4))+'px');
    cell.style.setProperty('--key-bg',color);cell.style.setProperty('--key-text',T.textFor(color));
    cell.firstElementChild.firstElementChild.hidden=key.w<Math.max(28,key.label.length*8+8)||key.h<18;
    const detail=t('keys.tooltip',{key:key.label,count:n(key.count),percent:I.percent(sum?key.count/sum:0)});
    cell.dataset.tooltip=detail;cell.setAttribute('aria-label',detail);
  }
}
send('ready');

$('takeover').addEventListener('click',()=>send('takeover'));
$('autostart')?.addEventListener('change',event=>{
  const enabled=event.target.checked;
  event.target.checked=data.auto_start===true;
  send('autostart',{enabled});
});
