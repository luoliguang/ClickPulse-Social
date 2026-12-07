const test=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const vm=require('node:vm');
const createI18n=require('../ui/i18n.js');
const H=require('../ui/history.js');
const K=require('../ui/keyboard.js');
const messages=require('../ui/locales.json');
const Themes=require('../ui/themes.js');
const Dropdowns=require('../ui/dropdown.js');
const Sport=require('../ui/sport.js');
const Share=require('../ui/share.js');

// Small DOM adapter to exercise the actual App event handlers and render flow.
class Element {
  constructor(id=''){
    this.id=id;this.dataset={};this.children=[];this.listeners={};this.attributes={};this.value='all';this.checked=false;this.replacements=0;
    this.classList={toggle(){}};this.style={values:{},setProperty(key,value){this.values[key]=value;}};
  }
  append(...children){this.children.push(...children);}
  replaceChildren(...children){this.children=children;this.replacements++;}
  get lastElementChild(){return this.children.at(-1);}
  get firstElementChild(){return this.children[0];}
  get options(){return this.children;}
  setAttribute(name,value){this.attributes[name]=value;}
  addEventListener(event,handler){this.listeners[event]=handler;}
  fire(event='click',values={}){this.listeners[event]?.({target:this,button:0,preventDefault(){},...values});}
  click(){this.fire();}
  scrollIntoView(options){this.scrolled=options;}
  focus(){if(this.ownerDocument)this.ownerDocument.activeElement=this;}
}
function app(platform='macos',legacyWebKit=false,reducedMotion=false){
  let document,now=0;
  const intervals=new Map();let timerId=0;
  const nodes=new Map(),get=id=>{
    if(!nodes.has(id))nodes.set(id,new Element(id));
    const node=nodes.get(id);node.ownerDocument=document;return node;
  };
  const nav=['overview','history','keys','share','leaderboard','settings','about'].map(id=>{const button=id==='about'?get('about-nav'):new Element();button.dataset.page=id;return button;});
  const pages=nav.map(button=>get(button.dataset.page));
  const leaderboardPeriods=['today','week','all'].map(period=>{const button=new Element();button.dataset.leaderboardPeriod=period;return button;});
  const leaderboardJoinModes=['new','recover'].map(mode=>{const button=new Element();button.dataset.joinMode=mode;return button;});
  const settingsLinks=['personalization-settings','handoff-settings','capture-settings','storage-settings','app-settings'].map(id=>{const b=new Element();b.dataset.settingsSection=id;return b;});
  for(const id of ['handoff-settings','capture-settings'])get(id).hidden=true;
  get('status').append(new Element());
  get('keyboard-layout').parentElement=new Element();
  get('keyboard-treemap').clientWidth=640;get('keyboard-treemap').clientHeight=279;
  const root=new Element('root');root.lang='en';
  document={documentElement:root,body:new Element(),getElementById:id=>['export','history-export','settings-pause','recording-description','quit','sport-open-mini','refresh-time','calendar-description'].includes(id)?null:get(id),
    querySelector(selector){return get(selector==='header'?'header':selector==='.sidebar'?'sidebar':'main');},
    querySelectorAll(selector){return selector==='nav button[data-page]'?nav:selector==='[data-settings-section]'?settingsLinks:selector==='.page'?pages:selector==='[data-leaderboard-period]'?leaderboardPeriods:selector==='[data-join-mode]'?leaderboardJoinModes:[];},
    createElement(){const node=new Element();node.ownerDocument=document;return node;},createElementNS(){const node=new Element();node.ownerDocument=document;return node;}};
  const setIntervalMock=(handler,ms)=>{const id=++timerId;intervals.set(id,{handler,ms});return id;},clearIntervalMock=id=>{intervals.delete(id);};
  const window={ipc:{postMessage(){}},presentationView:{compact:false},clickpulsePlatform:platform,clickpulseMessages:messages,clickpulseLocale:'en'};
  Object.assign(window,{matchMedia:()=>({matches:reducedMotion,addEventListener(){}}),performance:{now:()=>now},setInterval:setIntervalMock,clearInterval:clearIntervalMock});
  const context=vm.createContext({document,window,setTimeout,clearTimeout,setInterval:setIntervalMock,clearInterval:clearIntervalMock,...(legacyWebKit?{}:{ClickPulseSport:Sport,ClickPulseShare:Share,ClickPulseThemes:Themes,ClickPulseDropdowns:Dropdowns,ClickPulseI18n:createI18n(messages,'en',platform),ClickPulseHistory:H,ClickPulseKeyboard:K.create(platform)})});
  if(legacyWebKit){
    // Load the real modules in this realm: injected Node functions would keep
    // Node's newer built-ins and conceal a minimum-WebKit startup failure.
    vm.runInContext('Object.hasOwn=undefined;Array.prototype.at=undefined;',context);
    for(const module of ['themes','i18n','history','keyboard','dropdown','sport','share'])vm.runInContext(readFileSync('ui/'+module+'.js','utf8'),context);
  }
  vm.runInContext(readFileSync('ui/app.js','utf8'),context);
  vm.runInContext(readFileSync('ui/tooltip.js','utf8'),context);
  vm.runInContext(readFileSync('ui/presentation.js','utf8'),context);
  return {window,get,root,context,intervals,settingsLinks,leaderboardPeriods,leaderboardJoinModes,jumpTo(id){settingsLinks.find(b=>b.dataset.settingsSection===id).fire();},setTime(value){now=value;},selectRange(days){const select=get('trend-range-select');select.value=String(days);select.fire('change');},navigate(page){nav.find(button=>button.dataset.page===page).fire();}};
}
function receiveLeaderboard(app,state,requestId=0){app.window.receiveLeaderboard(requestId,state);}
function receiveLeaderboardError(app,message,requestId=0){app.window.receiveLeaderboardError(requestId,message);}
function receiveLeaderboardDevices(app,state,requestId=0){app.window.receiveLeaderboardDevices(requestId,state);}
function receiveLeaderboardVisibility(app,state,requestId=0){app.window.receiveLeaderboardVisibility(requestId,state);}

test('Mini-only startup accepts counts without history and preserves the full snapshot across expansion',()=>{
  const a=app();a.window.receiveView({compact:true});
  const mini={timezone:'system',today:{keyboard:12,mouse:3},capture:{listening:true},paused:false,source_mode:false,demo:false};
  a.window.receiveMini(mini);
  assert.equal(a.get('mini-today').textContent,'15');
  a.window.receivePaused(true);assert.equal(a.get('mini-pause-label').textContent,'Resume');
  a.window.receiveView({compact:false});
  const full=snapshot();a.window.receive(full);
  const today=a.get('today').textContent;
  a.window.receiveView({compact:true});a.window.receiveMini({...mini,today:{keyboard:100,mouse:2}});
  assert.equal(a.get('mini-today').textContent,'102');
  a.window.receiveView({compact:false});
  assert.equal(a.get('today').textContent,today);
  a.window.receiveMini({...mini,today:{keyboard:999,mouse:2}});
  assert.equal(a.get('today').textContent,today);
});

test('daily card page renders local data and restores versioned preferences',()=>{
  const a=app(),sent=[];a.window.ipc.postMessage=message=>sent.push(JSON.parse(message));
  a.window.receive(snapshot());
  a.window.receiveView({share_card:{version:1,template:'fingerprint',theme:'pink',ratio:'square',show_keyboard:true,show_mouse:false,show_peak:true,show_qr:false,show_brand:true,privacy:false}});
  a.navigate('share');
  assert.equal(a.get('page-title').textContent,messages.en['page.share']);
  assert.equal(a.get('share-theme').value,'pink');
  assert.equal(a.get('share-mouse').checked,false);
  assert.match(a.get('share-preview').innerHTML,/width="1080" height="1080"/);
  assert.match(a.get('share-preview').innerHTML,/120/);
  assert.equal(a.get('share-date-value').textContent,'Today · October 7, 2026');
  assert.equal(a.get('share-date-trigger').attributes['aria-label'],'Card date: Today · October 7, 2026');
  assert.equal(a.get('share-today').attributes['aria-pressed'],'true');
  assert.equal(a.get('share-period').value,'day');
  a.get('share-period').value='week';
  a.get('share-period').fire('change');
  assert.match(a.get('share-preview').innerHTML,/avg 120/);
  assert.doesNotMatch(a.get('share-preview').innerHTML,/00:00/);
});

const shareCell=(a,day)=>a.get('date-cal-grid').children.flatMap(row=>row.children).find(cell=>cell.dataset.day===day);
const dateLabel=trigger=>trigger.children[0].textContent;
const shareMonthCell=(a,month)=>a.get('date-cal-month-grid').children.flatMap(row=>row.children).find(cell=>cell.dataset.month===month);

test('share calendar keeps historical and empty dates across snapshots, period changes and midnight',()=>{
  const a=app(),s=snapshot();
  s.history_days.push({day:'2024-01-01',counts:{keyboard:40,mouse:3}});
  a.window.receive(s);a.navigate('share');
  const period=a.get('share-period'),today=a.get('share-today'),value=a.get('share-date-value');
  a.get('share-date-trigger').fire('click');
  assert.equal(a.get('picker-overlay').hidden,false);
  assert.equal(a.get('share-date-trigger').attributes['aria-expanded'],'true');
  a.get('date-cal-title').fire('click');
  a.get('date-cal-year-prev').click();a.get('date-cal-year-prev').click();
  shareMonthCell(a,'2024-01').click();
  assert.equal(a.get('date-cal-title').textContent,'January 2024');
  assert.equal(a.get('date-cal-prev').disabled,true);
  assert.equal(shareCell(a,'2024-01-01').disabled,undefined);
  assert.match(shareCell(a,'2024-01-01').className,/has-data/);
  assert.equal(shareCell(a,'2024-01-02').disabled,undefined,'empty days inside the range stay selectable');
  shareCell(a,'2024-01-02').click();
  assert.equal(a.get('picker-overlay').hidden,true);
  assert.equal(a.get('share-date-trigger').attributes['aria-expanded'],'false');
  assert.equal(value.textContent,'January 2, 2024');
  assert.equal(today.attributes['aria-pressed'],'false');
  assert.equal(a.get('share-preview-description').textContent,messages.en['share.no_data']);
  period.value='week';period.fire('change');
  assert.match(a.get('share-preview').innerHTML,/avg 43/);
  s.now='2026-10-08T00:05:00-07:00';a.window.receive(s);
  assert.equal(value.textContent,'January 2, 2024');assert.equal(today.attributes['aria-pressed'],'false');
  period.value='day';period.fire('change');today.click();assert.equal(value.textContent,'Today · October 8, 2026');
  s.now='2026-10-09T00:05:00-07:00';a.window.receive(s);assert.equal(value.textContent,'Today · October 9, 2026');
});

test('share calendar bounds, month jump and keyboard navigation stay inside recorded days',()=>{
  const a=app(),s=snapshot();s.history_days.push({day:'2024-01-01',counts:{keyboard:40,mouse:3}});
  a.window.receive(s);a.navigate('share');
  a.get('share-date-trigger').fire('click');
  const grid=a.get('date-cal-grid');
  assert.equal(a.get('date-cal-title').textContent,'October 2026');
  assert.equal(a.get('date-cal-next').disabled,true,'the current month has no next month');
  assert.equal(shareCell(a,'2026-10-07').attributes['aria-current'],'date');
  assert.match(shareCell(a,'2026-10-07').className,/has-data/);
  assert.equal(shareCell(a,'2026-10-08').disabled,true,'future days stay disabled');
  assert.equal(shareCell(a,'2026-10-06').disabled,undefined);
  a.get('date-cal-prev').click();
  assert.equal(a.get('date-cal-title').textContent,'September 2026');
  a.get('date-cal-title').fire('click');
  assert.equal(a.get('date-cal-months').hidden,false);
  assert.equal(a.get('date-cal-grid').hidden,true);
  assert.equal(a.get('picker-hint').hidden,true);
  assert.equal(shareMonthCell(a,'2026-11').disabled,true,'months after today stay disabled');
  assert.equal(shareMonthCell(a,'2026-01').disabled,undefined);
  a.get('date-cal-year-prev').click();
  assert.equal(a.get('date-cal-year-label').textContent,'2025');
  shareMonthCell(a,'2025-01').click();
  assert.equal(a.get('date-cal-months').hidden,true);
  assert.equal(a.get('date-cal-title').textContent,'January 2025');
  assert.equal(a.context.document.activeElement.dataset.day,'2025-01-01');
  grid.fire('keydown',{key:'ArrowRight'});
  assert.equal(shareCell(a,'2025-01-02').tabIndex,0);
  grid.fire('keydown',{key:'Home'});assert.equal(shareCell(a,'2024-12-30').tabIndex,0);
  grid.fire('keydown',{key:'End'});assert.equal(shareCell(a,'2025-01-05').tabIndex,0);
  for(let step=0;step<8;step++)grid.fire('keydown',{key:'ArrowLeft'});
  assert.equal(a.get('date-cal-title').textContent,'December 2024');
  for(let step=0;step<400;step++)grid.fire('keydown',{key:'PageUp'});
  assert.equal(a.get('date-cal-title').textContent,'January 2024');
  assert.equal(shareCell(a,'2024-01-28').tabIndex,0);
  grid.fire('keydown',{key:'PageUp'});
  assert.equal(a.get('date-cal-title').textContent,'January 2024');
  assert.equal(shareCell(a,'2024-01-28').tabIndex,0,'navigation stops at the first recorded month');
  grid.fire('keydown',{key:'ArrowLeft'});
  assert.equal(shareCell(a,'2024-01-27').tabIndex,0);
  grid.fire('keydown',{key:'ArrowUp'});assert.equal(a.get('date-cal-title').textContent,'January 2024');
  a.get('date-cal-next').click();
  assert.equal(a.get('date-cal-title').textContent,'February 2024');
});

test('Mini ignores stale timezone results and needs no full snapshot to show errors',()=>{
  const a=app();a.window.receiveView({compact:true,timezone:'Asia/Shanghai'});
  const mini={timezone:'Asia/Shanghai',today:{keyboard:7,mouse:1},capture:{listening:false,error:'capture failed'},paused:false};
  a.window.receiveMini(mini);assert.equal(a.get('mini-today').textContent,'8');
  a.window.receiveMini({...mini,timezone:'system',today:{keyboard:999,mouse:0}});
  assert.equal(a.get('mini-today').textContent,'8');
  assert.equal(a.get('mini-status').textContent,messages.en['status.recording_error']);
});

test('Sport polls only in enabled visible Mini windows and discards historical or resume bursts',()=>{
  const a=app(),sent=[];a.window.ipc.postMessage=message=>sent.push(JSON.parse(message));
  a.window.receive(snapshot());assert.equal(a.intervals.size,0);
  a.window.receiveView({sport_enabled:true,sport_visible:true,compact:false});assert.equal(a.intervals.size,0);
  a.window.receiveView({compact:true});assert.equal(a.intervals.size,1);assert.equal([...a.intervals.values()][0].ms,250);
  assert.equal(sent[sent.length-1].action,'sport_sample');
  a.window.receiveSport({keyboard:0,mouse:50000,available:true});
  for(let i=1;i<=4;i++){a.setTime(i*250);a.window.receiveSport({keyboard:0,mouse:50000+i*3,available:true});}
  assert.equal(a.get('mini-sport-grade').textContent,'SS');assert.equal(a.get('mini-status').hidden,true);
  a.window.receiveView({compact:false});assert.equal(a.intervals.size,0);
  a.setTime(6000);a.window.receiveView({compact:true});a.window.receiveSport({keyboard:0,mouse:90000,available:true});
  assert.equal(a.get('mini-sport-cps').textContent,'0.0');
  a.window.receiveView({visible:false});assert.equal(a.intervals.size,0);
  a.window.receiveView({visible:true});assert.equal(a.intervals.size,1);
  a.window.receiveView({sport_visible:false});assert.equal(a.intervals.size,0);
  assert.equal(a.get('mini-sport').hidden,true);assert.equal(a.get('mini-status').hidden,false);
});

test('reduced-motion Mini still shows SS speed without enabling animation',()=>{
  const a=app('macos',false,true);a.window.receiveView({compact:true,sport_enabled:true,sport_visible:true});
  a.window.receiveSport({keyboard:0,mouse:100,available:true});
  for(let i=1;i<=4;i++){a.setTime(i*250);a.window.receiveSport({keyboard:0,mouse:100+i*3,available:true});}
  assert.equal(a.get('mini-sport-grade').textContent,'SS');
  assert.equal(a.get('mini-widget').dataset.moving,'false');
});

test('Mini Sport controls retain Warp for old preferences and clear energy on pause or error',()=>{
  const a=app(),sent=[];a.window.ipc.postMessage=message=>sent.push(JSON.parse(message));
  a.get('mini-sport').fire();assert.deepEqual(sent.pop(),{action:'sport',enabled:true});
  a.window.receiveView({compact:true,sport_enabled:true,sport_visible:true,sport_skin:'beat'});
  assert.equal(a.get('mini-widget').dataset.sportSkin,'warp');
  a.window.receiveSport({keyboard:0,mouse:0,available:true});a.setTime(250);a.window.receiveSport({keyboard:0,mouse:2,available:true});
  a.window.receiveSport({keyboard:0,mouse:4,available:true,paused:true});assert.equal(a.get('mini-sport-cps').textContent,'0.0');
  a.window.receiveView({locale:'zh-CN',language_preference:'zh-CN'});
  assert.equal(a.get('mini-sport').attributes['aria-label'],messages['zh-CN']['sport.disable']);
  a.get('sport-visible').checked=false;a.get('sport-visible').fire('change');
  assert.deepEqual(sent.pop(),{action:'sport_visible',visible:false});
  a.window.receiveView({sport_visible:false,sport_enabled:false});assert.equal(a.get('mini-sport-readout').hidden,true);
  assert.equal(a.get('mini-widget').dataset.sportSkin,'warp');
  a.window.failure('offline');assert.equal(a.get('mini-sport-cps').textContent,'0.0');
});

test('all eight languages update Mini Sport, access names and deferred settings without resetting its state',()=>{
  for(const platform of ['macos','windows'])for(const locale of ['en','zh-CN','zh-TW','ja','ko','fr','de','es']){
    const a=app(platform);a.window.receive(snapshot());
    a.window.receiveView({compact:true,sport_enabled:true,sport_visible:true,sport_skin:'beat',locale,language_preference:locale});
    a.window.receiveSport({keyboard:100,mouse:20,available:true});a.setTime(250);a.window.receiveSport({keyboard:102,mouse:20,available:true});
    assert.equal(a.root.lang,locale);
    assert.equal(a.get('mini-sport').attributes['aria-label'],messages[locale]['sport.disable']);
    assert.equal(a.get('mini-sport-caption').textContent,'Sport · '+messages[locale]['sport.rank_b']);
    assert.equal(a.get('mini-sport-readout').attributes['aria-label'],createI18n(messages,locale).t('sport.mini_readout',{rank:'B',speed:createI18n(messages,locale).decimal(2,1)}));
    a.window.receiveView({compact:false});a.navigate('settings');
    assert.equal(a.get('mini-widget').dataset.sportSkin,'warp');
    assert.equal(a.get('mini-sport').attributes['aria-pressed'],'true');
    assert.equal(a.get('page-title').textContent,messages[locale]['page.settings']);
  }
});
function snapshot(){
  const counts={keyboard:100,mouse:20};
  const day={day:'2026-10-07',counts};
  return {now:'2026-10-07T12:00:00-07:00',today:counts,week:counts,lifetime:counts,days:[day],history_days:[day],
    windows:[{seconds:60,counts:{keyboard:2,mouse:1},approximate:false}],keyboard_stats:{physical:[{code:0,count:100}]},
    capture:{listening:true,permission_needed:false,error:null},paused:false,source_mode:false,setup_pending:false,auto_start:true,auto_start_available:true,database_mode:'default',database_path:'/current/events.sqlite3'};
}
function keyCells(a){
  const visit=node=>node.dataset.key?[node]:node.children.flatMap(visit);
  return visit(a.get('keyboard-layout'));
}

test('Pause acknowledges immediately while statistics are pending and stale replies cannot undo it',()=>{
  for(const platform of ['macos','windows'])for(const compact of [false,true])for(const source_mode of [false,true]){
    const a=app(platform),s={...snapshot(),source_mode};
    a.window.receive(s);a.window.receiveView({compact,sport_enabled:true,sport_visible:true});
    a.window.receiveSport({keyboard:0,mouse:0,available:true});a.setTime(250);
    a.window.receiveSport({keyboard:10,mouse:0,available:true});
    a.window.receivePaused(true);
    assert.equal(a.get('pause').textContent,messages.en[source_mode?'action.resume_refresh':'action.resume']);
    assert.equal(a.get('mini-pause').attributes['aria-label'],messages.en[source_mode?'action.resume_refresh':'action.resume']);
    assert.equal(a.get('status').lastElementChild.textContent,messages.en['status.paused']);
    assert.equal(a.get('mini-sport-cps').textContent,'0.0');
    a.window.receive(s);a.window.receiveSport({keyboard:20,mouse:0,available:true,paused:false});
    assert.equal(a.get('mini-pause-label').textContent,messages.en['mini.resume']);
    assert.equal(a.get('mini-sport-cps').textContent,'0.0');
    a.window.receivePaused(false);a.window.receive({...s,paused:true});
    assert.equal(a.get('mini-pause-label').textContent,messages.en['mini.pause']);
    assert.equal(a.get('pause').textContent,messages.en[source_mode?'action.pause_refresh':'action.pause']);
  }
  const a=app('windows');a.window.receivePaused(true);
  assert.equal(a.get('pause').textContent,messages.en['action.resume']);
  assert.equal(a.get('mini-pause-label').textContent,messages.en['mini.resume']);
  a.window.receive(snapshot());
  assert.equal(a.get('pause').textContent,messages.en['action.resume']);
});
test('the app starts and renders history without Safari 15.4 built-ins',()=>{
  const a=app('macos',true),s=snapshot();
  s.history_days=[{day:'2025-12-31',counts:{keyboard:3,mouse:1}},...s.history_days];
  a.window.receive(s);
  assert.equal(a.get('heatmap').children.length,2);
  assert.equal(a.get('heatmap').children[1].children[0].children[1].textContent,'Jan 1 — Oct 7');
  assert.equal(a.get('active-days').textContent,'2 active days');
  a.navigate('history');
  assert.equal(a.get('history-table').children[0].children[3].textContent,'120');
  a.navigate('keys');a.get('keyboard-view-toggle').fire();
  assert.equal(a.get('keyboard-treemap').children[0].dataset.key,'A');
  a.window.receiveView({theme:'teal',locale:'zh-CN',language_preference:'system'});
  a.navigate('overview');
  assert.equal(a.root.dataset.theme,'teal');
  assert.equal(a.get('active-days').textContent,'2 个记录日');
  assert.equal(vm.runInContext('typeof Object.hasOwn+":"+typeof Array.prototype.at',a.context),'undefined:undefined');
});
test('legacy own-property checks reject inherited themes and interpolation values',()=>{
  const a=app('macos',true);
  assert.equal(vm.runInContext('ClickPulseThemes.get("constructor").name',a.context),'blue');
  assert.equal(vm.runInContext('ClickPulseThemes.get("__proto__").name',a.context),'blue');
  assert.equal(vm.runInContext('ClickPulseI18n.t("common.year",Object.create({year:"inherited"}))',a.context),'{year}');
  assert.equal(vm.runInContext('ClickPulseI18n.t("common.year",Object.assign(Object.create(null),{year:2026,hasOwnProperty:null}))',a.context),'2026');
});
test('integrated headers drag from empty space without intercepting controls or right clicks',()=>{
  for(const platform of ['macos','windows','linux']){
    const a=app(platform),sent=[];
    a.window.ipc.postMessage=message=>sent.push(JSON.parse(message));
    const drag=a.get('header').listeners.mousedown;
    let prevented=0;
    const event=(button,control)=>({button,target:{closest(){return control;}},preventDefault(){prevented++;}});
    drag(event(2,null));drag(event(0,{}));
    assert.equal(sent.length,0);assert.equal(prevented,0);
    drag(event(0,null));
    assert.deepEqual(sent,[{action:'drag'}]);assert.equal(prevented,1);
  }
});
for(const platform of ['windows','linux'])test(`${platform} controls and close choices send distinct actions with optional persistence`,()=>{
  const a=app(platform),sent=[];a.window.ipc.postMessage=message=>sent.push(JSON.parse(message));
  for(const id of ['window-minimize','window-maximize','window-close'])a.get(id).fire();
  assert.deepEqual(sent.map(message=>message.action),['minimize','maximize','close']);
  sent.length=0;
  a.get('close-overlay').hidden=true;a.window.requestClose();
  assert.equal(a.get('close-overlay').hidden,false);assert.equal(a.get('main').inert,true);
  assert.equal(a.get('close-remember').checked,false);
  a.get('close-hide').fire();assert.equal(a.get('close-overlay').hidden,true);assert.equal(a.get('main').inert,false);
  assert.deepEqual(sent,[{action:'close_decision',close_action:'hide',remember:false}]);
  a.window.requestClose();a.get('close-remember').checked=true;a.get('close-quit').fire();
  assert.deepEqual(sent.at(-1),{action:'close_decision',close_action:'quit',remember:true});
  a.window.requestClose();assert.equal(a.get('close-remember').checked,false);
  const before=sent.length;a.get('close-cancel').fire();assert.equal(sent.length,before);
  a.window.receiveView({close_action:'quit',maximized:true,locale:'en'});
  assert.equal(a.get('close-action-select').value,'quit');assert.equal(a.get('window-maximize').attributes['aria-label'],'Restore window');
  a.window.receiveView({locale:'zh-CN'});assert.equal(a.get('window-maximize').attributes['aria-label'],'还原窗口');
  a.get('close-action-select').value='ask';a.get('close-action-select').fire('change');
  assert.deepEqual(sent.at(-1),{action:'close_preference',close_action:'ask'});
  assert.equal(app('macos').window.requestClose,undefined);
});
for(const platform of ['windows','linux'])test(`${platform} close prompt traps keyboard focus, cancels on Escape and ignores header control double clicks`,()=>{
  const a=app(platform),sent=[];a.window.ipc.postMessage=message=>sent.push(JSON.parse(message));
  a.get('close-overlay').hidden=true;a.window.requestClose();
  const key=a.get('close-overlay').listeners.keydown;
  let prevented=0;key({key:'Tab',preventDefault(){prevented++;}});
  a.get('close-quit').fire();assert.equal(sent.at(-1).close_action,'quit');
  a.window.requestClose();key({key:'Escape',preventDefault(){prevented++;}});
  assert.equal(a.get('close-overlay').hidden,true);assert.equal(a.get('main').inert,false);assert.equal(prevented,2);
  const doubleClick=a.get('header').listeners.dblclick;
  const before=sent.length;doubleClick({button:0,target:{closest(){return {};}}});assert.equal(sent.length,before);
  doubleClick({button:0,target:{closest(){return null;}}});assert.equal(sent.at(-1).action,'maximize');
});
test('calendar literary aside uses only selected keyboard history and follows range, live counts and language',()=>{
  const a=app(),s=snapshot();
  s.history_days=[{day:'2025-06-01',counts:{keyboard:700000,mouse:5000000}},{day:'2026-10-07',counts:{keyboard:1400000,mouse:9000000}}];
  a.window.receive(s);
  const aside=a.get('calendar-aside');
  assert.equal(aside.hidden,false);assert.match(aside.textContent,/About 3 copies of Pride and Prejudice/);
  assert.equal(aside.dataset.tooltip,messages.en['calendar.literary_basis']);
  const range=a.get('calendar-range-select');range.value='2025';range.fire('change');
  assert.match(aside.textContent,/About 1 copy of Pride and Prejudice/);
  range.value='90';range.fire('change');assert.match(aside.textContent,/About 2 copies/);
  a.window.receiveView({locale:'zh-CN',language_preference:'system'});
  assert.equal(aside.textContent,'这些按键，约够写完 2 本《傲慢与偏见》。');
  a.window.receive({...s,history_days:[s.history_days[0],{day:'2026-10-07',counts:{keyboard:2100000,mouse:9000000}}]});
  assert.equal(aside.textContent,'这些按键，约够写完 3 本《傲慢与偏见》。');
  a.navigate('settings');a.window.receive({...s,history_days:[{day:'2026-10-07',counts:{keyboard:1,mouse:9000000}}]});a.navigate('overview');
  assert.equal(aside.textContent,'故事，正从这些按键开始。');
  a.window.receive({...s,history_days:[{day:'2026-10-07',counts:{keyboard:0,mouse:9000000}}]});
  assert.equal(aside.hidden,true);assert.equal(aside.textContent,'');
});
test('view toggle replaces the total, uses current proportional counts and restores the unchanged keyboard',()=>{
  for(const platform of ['macos','windows']){
    const a=app(platform),s=snapshot();
    s.keyboard_stats={physical:[{code:0,count:80},{code:1,count:20},{code:999,count:10},{code:115,count:2}]};
    a.window.receive(s);a.navigate('keys');
    const layout=a.get('keyboard-layout'),order=keyCells(a).filter(cell=>cell.dataset.key!=='home').map(cell=>cell.dataset.key);
    a.get('keyboard-view-toggle').fire();
    const blocks=a.get('keyboard-treemap');
    assert.equal(layout.parentElement.hidden,true);assert.equal(blocks.hidden,false);
    assert.equal(a.get('keyboard-view-toggle').attributes['aria-pressed'],'true');
    assert.equal(a.get('keyboard-view-label').textContent,'Keyboard layout');
    assert.equal(blocks.children.some(cell=>cell.dataset.key==='other'),false);
    assert.equal(blocks.children.some(cell=>cell.dataset.key==='home'),platform==='windows');
    const area=id=>{const cell=blocks.children.find(cell=>cell.dataset.key===id);return parseFloat(cell.style.width)*parseFloat(cell.style.height);};
    assert.ok(Math.abs(area('A')/area('S')-4)<1e-9);
    const first=blocks.children.find(cell=>cell.dataset.key==='A'),before=first.style.values['--key-bg'];
    a.window.receive({...s,keyboard_stats:{physical:[{code:0,count:100},{code:1,count:20},{code:115,count:2}]}});
    assert.match(first.attributes['aria-label'],/100/);assert.ok(Math.abs(area('A')/area('S')-5)<1e-9);
    a.window.receiveView({theme:'teal',locale:'zh-CN',language_preference:'system'});
    assert.notEqual(first.style.values['--key-bg'],before);
    assert.equal(a.get('keyboard-view-label').textContent,'键盘布局');
    a.navigate('overview');a.navigate('keys');assert.equal(blocks.hidden,false);
    a.get('keyboard-view-toggle').fire();
    assert.equal(layout.parentElement.hidden,false);assert.equal(blocks.hidden,true);
    assert.equal(a.get('keyboard-view-label').textContent,'色块图');
    assert.deepEqual(keyCells(a).filter(cell=>cell.dataset.key!=='home').map(cell=>cell.dataset.key),order);
    assert.equal(keyCells(a).find(cell=>cell.dataset.key==='A').lastElementChild.textContent,'100');
  }
  assert.doesNotMatch(readFileSync('ui/index.html','utf8'),/keyboard-total/);
});
test('an empty treemap recovers when new counts arrive and follows locale changes',()=>{
  const a=app(),s=snapshot();s.keyboard_stats={physical:[]};
  a.window.receive(s);a.navigate('keys');a.get('keyboard-view-toggle').fire();
  assert.equal(a.get('keyboard-treemap').firstElementChild.textContent,messages.en['common.empty']);
  a.window.receive({...s,keyboard_stats:{physical:[{code:49,count:1}]}});
  assert.equal(a.get('keyboard-treemap').children.length,1);
  assert.equal(a.get('keyboard-treemap').firstElementChild.dataset.key,'space');
});
test('both keyboard footers share visible used keys across hidden counts, live additions, locale and navigation',()=>{
  for(const platform of ['macos','windows']){
    const a=app(platform),s=snapshot(),count=platform==='macos'?0:2;
    const next=physical=>({...s,keyboard_stats:{physical}});
    const hidden=[{code:115,count:1000},{code:86,count:7},{code:999,count:3}];
    a.window.receive(next(hidden));a.navigate('keys');
    assert.equal(a.get('keyboard-coverage').textContent,`${count} keys used`);
    a.get('keyboard-view-toggle').fire();
    assert.equal(a.get('keyboard-coverage').textContent,`${count} keys used`);
    assert.equal(a.get('keyboard-treemap').children.filter(key=>key.dataset.key).length,count);
    a.window.receive(next([...hidden,{code:0,count:5}]));
    assert.equal(a.get('keyboard-coverage').textContent,`${count+1} keys used`);
    a.get('keyboard-view-toggle').fire();
    assert.equal(a.get('keyboard-coverage').textContent,`${count+1} keys used`);
    a.window.receiveView({theme:'teal',locale:'zh-CN',language_preference:'system'});
    assert.equal(a.get('keyboard-coverage').textContent,`使用过 ${count+1} 个按键`);
    a.navigate('overview');
    a.window.receive(next([...hidden,{code:0,count:6},{code:49,count:1}]));
    a.navigate('keys');a.get('keyboard-view-toggle').fire();
    assert.equal(a.get('keyboard-coverage').textContent,`使用过 ${count+2} 个按键`);
    a.get('keyboard-view-toggle').fire();
    assert.equal(a.get('keyboard-coverage').textContent,`使用过 ${count+2} 个按键`);
    assert.equal(keyCells(a).find(key=>key.dataset.key==='A').lastElementChild.textContent,'6');
    a.window.receive(next([]));
    assert.equal(a.get('keyboard-coverage').textContent,'使用过 0 个按键');
    a.get('keyboard-view-toggle').fire();
    assert.equal(a.get('keyboard-coverage').textContent,'使用过 0 个按键');
  }
});
test('Windows settings report native capture without offering macOS permission controls',()=>{
  const a=app('windows');a.window.receive(snapshot());a.navigate('settings');
  assert.equal(a.get('permission-row').hidden,true);assert.equal(a.get('capture-settings').hidden,true);
  assert.equal(a.get('permission-description').textContent,messages.en['settings.windows_capture']);
  assert.equal(a.get('autostart-row').hidden,false);
  a.window.receive({...snapshot(),capture:{listening:false,error:'failure'}});
  assert.equal(a.get('permission-description').textContent,messages.en['status.unavailable']);
});

test('macOS access guidance explains stale grants and names a completed update',()=>{
  const a=app(),s=snapshot(),denied={...s,capture:{listening:false,permission_needed:true,error:null}};
  a.window.receive(denied);
  assert.equal(a.get('permission-banner').hidden,false);
  assert.equal(a.get('permission-title').hidden,false);assert.equal(a.get('permission-updated-title').hidden,true);
  a.navigate('settings');assert.equal(a.get('permission-reset-settings').hidden,false);
  a.window.receiveUpdateNotice({success:false,version:'0.3.0'});
  assert.equal(a.get('permission-updated-title').hidden,true);
  // The notice can arrive after the first snapshot; the banner updates at once.
  a.window.receiveUpdateNotice({success:true,version:'0.3.0',notes:['Faster updates','Clearer results']});
  assert.equal(a.get('update-complete-overlay').hidden,false);
  assert.equal(a.get('update-complete-description').textContent,createI18n(messages,'en').t('update.completed_description',{version:'0.3.0'}));
  assert.deepEqual(a.get('update-complete-list').children.map(item=>item.textContent),['Faster updates','Clearer results']);
  a.get('update-complete-done').fire();assert.equal(a.get('update-complete-overlay').hidden,true);
  assert.equal(a.get('permission-title').hidden,true);assert.equal(a.get('permission-updated-title').hidden,false);
  a.window.receive(s);
  assert.equal(a.get('permission-banner').hidden,true);assert.equal(a.get('permission-reset-settings').hidden,true);
  const w=app('windows');w.navigate('settings');w.window.receive(denied);
  assert.equal(w.get('permission-reset-settings').hidden,true);
});

test('update notice picks localized Chinese notes by locale',()=>{
  const a=app();
  const items=()=>a.get('update-complete-list').children.map(item=>item.textContent);
  a.window.receiveView({locale:'zh-CN',language_preference:'zh-CN'});
  a.window.receiveUpdateNotice({success:true,version:'0.3.0',notes:['Faster updates'],notes_zh_cn:['更快的更新','更清晰的结果']});
  assert.deepEqual(items(),['更快的更新','更清晰的结果']);
  a.get('update-complete-done').fire();
  a.window.receiveView({locale:'en',language_preference:'en'});
  a.window.receiveUpdateNotice({success:true,version:'0.3.1',notes:['Faster updates'],notes_zh_cn:['更快的更新']});
  assert.deepEqual(items(),['Faster updates']);
  a.get('update-complete-done').fire();
  a.window.receiveView({locale:'zh-CN',language_preference:'zh-CN'});
  a.window.receiveUpdateNotice({success:true,version:'0.3.2',notes:['English only']});
  assert.deepEqual(items(),[messages['zh-CN']['update.notes_unavailable']],'keeps a Chinese dialog Chinese when an old updater omitted localized notes');
  a.get('update-complete-done').fire();
  a.window.receiveView({locale:'en',language_preference:'en'});
  a.window.receiveUpdateNotice({success:true,version:'0.3.3',notes:['English first'],notes_zh_cn:['同步后的中文']});
  assert.deepEqual(items(),['English first']);
  a.window.receiveView({locale:'zh-CN',language_preference:'zh-CN'});
  assert.deepEqual(items(),['同步后的中文'],'rerenders an open notice after the persisted locale arrives');
  assert.equal(a.get('update-complete-description').textContent,createI18n(messages,'zh-CN').t('update.completed_description',{version:'0.3.3'}));
});

test('settings distinguish storage modes and only offer login startup for the default database',()=>{
  const a=app('windows');a.navigate('settings');
  for(const mode of ['default','custom','source','demo']){
    const s={...snapshot(),database_mode:mode,auto_start_available:mode==='default',source_mode:mode==='source',demo:mode==='demo'};
    a.window.receive(s);
    assert.equal(a.get('autostart-row').hidden,mode!=='default');
    assert.equal(a.get('db-path').textContent,mode==='demo'?messages.en['demo.storage']:s.database_path);
    assert.equal(a.get('db-description').textContent,messages.en[mode==='default'?'storage.directory_description':'settings.storage_'+mode]);
    assert.equal(a.get('storage-directory').hidden,mode!=='default');
    assert.equal(a.get('import-history-row').hidden,mode!=='default');
    a.window.receiveView({locale:'zh-CN',language_preference:'system'});
    assert.equal(a.get('db-description').textContent,messages['zh-CN'][mode==='default'?'storage.directory_description':'settings.storage_'+mode]);
    a.window.receiveView({locale:'en',language_preference:'system'});
  }
});

test('selected main and Mini statistics keep updating without losing copy selection',()=>{
  for(const platform of ['macos','windows'])for(const id of ['today','mini-today'])for(const backwards of [false,true]){
    const a=app(platform),s={...snapshot(),today:{keyboard:8,mouse:1}};a.window.receive(s);
    const node=a.get(id);let value=node.textContent;
    const text={nodeType:3,get data(){return value;},set data(next){value=next;selection.anchorOffset=selection.focusOffset=0;}};
    Object.defineProperty(node,'textContent',{get(){return text.data;},set(next){text.data=next;}});
    node.firstChild=text;node.childNodes=[text];
    const selection={isCollapsed:false,rangeCount:1,anchorNode:text,focusNode:text,anchorOffset:backwards?1:0,focusOffset:backwards?0:1,
      getRangeAt:()=>({intersectsNode:target=>target===node}),
      setBaseAndExtent(anchor,from,focus,to){this.anchorNode=anchor;this.anchorOffset=from;this.focusNode=focus;this.focusOffset=to;}};
    a.window.getSelection=()=>selection;
    for(const count of [10,12345,7]){
      a.window.receive({...s,today:{keyboard:count-1,mouse:1}});
      const expected=count.toLocaleString('en');
      assert.equal(node.textContent,expected,'selected count must match the latest snapshot');
      assert.equal(selection.anchorNode,text);assert.equal(selection.focusNode,text);
      assert.equal(selection.anchorOffset,backwards?expected.length:0);
      assert.equal(selection.focusOffset,backwards?0:expected.length);
      assert.equal(text.data.slice(Math.min(selection.anchorOffset,selection.focusOffset),Math.max(selection.anchorOffset,selection.focusOffset)),expected,'copy selection covers the current count');
    }
  }
});

test('mode changes clear stale selections while same-mode refreshes retain copying',()=>{
  for(const platform of ['macos','windows','linux']){
    const a=app(platform);let clears=0;
    a.window.getSelection=()=>({removeAllRanges(){clears++;}});
    a.window.receiveView({compact:false});assert.equal(clears,0);
    a.window.receiveView({compact:true});assert.equal(clears,1);
    a.window.receiveView({compact:true,pinned:false});assert.equal(clears,1);
    a.window.receiveView({visible:false});assert.equal(clears,1);
    a.window.receiveView({compact:false,visible:true});assert.equal(clears,2);
    a.window.receiveView({compact:false});assert.equal(clears,2);
  }
});

test('data processing prevents another mutation while page navigation remains available',()=>{
  const a=app();a.window.receive(snapshot());a.window.receiveDataBusy(true);
  assert.equal(a.get('data-operation-status').hidden,false);
  for(const id of ['storage-directory','import-history','reveal'])assert.equal(a.get(id).disabled,true);
  a.navigate('history');assert.equal(a.get('page-title').textContent,messages.en['page.history']);
  a.navigate('settings');assert.equal(a.get('reveal').disabled,true);
  a.window.receiveDataBusy(false);assert.equal(a.get('data-operation-status').hidden,true);
  for(const id of ['storage-directory','import-history','reveal'])assert.equal(a.get(id).disabled,false);
});

test('history processing stays visible across language switches and blocks overlapping work',()=>{
  const a=app(),s={...snapshot(),source_mode:true,setup_pending:true,database_mode:'source'};a.window.receive(s);
  a.window.receiveDataBusy(true);
  for(const locale of Object.keys(messages)){
    a.window.setInterfaceLanguage(locale,locale);
    assert.equal(a.get('data-operation-message').textContent,messages[locale]['storage.processing']);
    a.navigate('settings');assert.equal(a.get('takeover').disabled,true);
    a.navigate('history');assert.equal(a.get('import-history').disabled,true);
    assert.equal(a.get('data-operation-status').hidden,false);
  }
  a.window.receiveDataBusy(false);
  assert.equal(a.get('data-operation-status').hidden,true);
  assert.equal(a.get('takeover').disabled,false);
  a.window.receive({...s,capture:{listening:false,permission_needed:true,error:null}});
  a.window.receiveDataBusy(true);a.window.receiveDataBusy(false);
  assert.equal(a.get('takeover').disabled,true);
});

test('the Windows heatmap shows the main keyboard plus a numpad for extended input',()=>{
  const a=app('windows'),s=snapshot();a.navigate('keys');
  for(const physical of [[],[{code:115,count:100},{code:86,count:40},{code:49,count:2}]]){
    a.window.receive({...s,keyboard_stats:{physical}});
    const main=a.get('keyboard-layout').children[0];
    const rows=main.children.filter(row=>!row.className.includes('supplemental-row'));
    assert.equal(rows.length,6);
    assert.ok(rows[5].children.some(cell=>cell.dataset.key==='space'));
    assert.ok(!rows.flatMap(row=>row.children).some(cell=>['home','num4'].includes(cell.dataset.key)));
    const extended=a.get('keyboard-layout').children[1];
    assert.equal(extended.hidden,!physical.length);
    if(physical.length){
      assert.equal(extended.children[0].className,'keyboard-editing');
      assert.equal(extended.children[1].className,'numpad-grid');
      assert.equal(extended.children[1].children.find(cell=>cell.dataset.key==='num4').firstElementChild.textContent,'4');
    }
    assert.equal(a.get('keyboard-coverage').textContent,physical.length?'3 keys used':'0 keys used');
  }
  assert.match(readFileSync('ui/style.css','utf8'),/\.numpad-grid\s*\{display:grid/);
});
test('refresh only draws the selected page and skips unchanged charts',()=>{
  const a=app(),s=snapshot();a.window.receive(s);
  assert.equal(a.get('trend-chart').replacements,1);
  assert.equal(a.get('history-chart').replacements,0);
  assert.equal(a.get('keyboard-layout').replacements,0);
  a.window.receive({...s,now:'2026-10-07T12:00:02-07:00'});
  assert.equal(a.get('trend-chart').replacements,1);
  assert.equal(a.get('donut').replacements,1);
  assert.equal(a.get('windows').replacements,1);
  a.navigate('settings');
  const changed={...s,today:{keyboard:111,mouse:22},lifetime:{keyboard:111,mouse:22},history_days:[{day:'2026-10-07',counts:{keyboard:111,mouse:22}}]};
  a.window.receive(changed);
  assert.equal(a.get('trend-chart').replacements,1);
  assert.equal(a.get('db-path').textContent,'/current/events.sqlite3');
  a.navigate('history');
  assert.equal(a.get('history-table').children[0].children[3].textContent,'133');
  assert.equal(a.get('history-chart').replacements,1);
});
test('a page visited after hidden updates receives the latest keyboard counts',()=>{
  const a=app(),s=snapshot();a.window.receive(s);a.navigate('settings');
  a.window.receive({...s,keyboard_stats:{physical:[{code:0,count:123}]}});
  assert.equal(a.get('keyboard-layout').replacements,0);
  a.navigate('keys');
  assert.equal(keyCells(a).find(cell=>cell.dataset.key==='A').lastElementChild.textContent,'123');
  a.window.receive({...s,keyboard_stats:{physical:[{code:0,count:124}]}});
  assert.equal(keyCells(a).find(cell=>cell.dataset.key==='A').lastElementChild.textContent,'124');
  assert.equal(a.get('keyboard-layout').replacements,1);
});
test('extended keys refresh while unresolved history never creates a key in either language',()=>{
  const a=app('windows'),s=snapshot();a.window.receive(s);a.navigate('keys');
  const next={...s,keyboard_stats:{physical:[{code:0,count:100},{code:115,count:4},{code:999,count:7}]}};
  a.window.receive(next);
  const cells=()=>keyCells(a);
  assert.equal(a.get('keyboard-layout').replacements,2);
  assert.equal(cells().find(cell=>cell.dataset.key==='home').lastElementChild.textContent,'4');
  assert.equal(cells().some(cell=>cell.dataset.key==='other'),false);
  assert.equal(cells().find(cell=>cell.dataset.key==='A').lastElementChild.textContent,'100');
  a.window.receiveView({locale:'zh-CN',language_preference:'system'});
  assert.equal(cells().some(cell=>cell.dataset.key==='other'),false);
  assert.equal(a.get('keyboard-layout').replacements,2);
  a.window.receive(s);
  assert.equal(cells().some(cell=>cell.dataset.key==='other'),false);
  assert.equal(a.get('keyboard-layout').replacements,3);
});
test('unknown history appearing or disappearing changes the total without rearranging the keyboard',()=>{
  const a=app(),s=snapshot();a.window.receive(s);a.navigate('keys');
  const layout=a.get('keyboard-layout'),order=()=>layout.children.map(row=>row.children.map(cell=>cell.dataset.key));
  const initial=order();
  a.window.receive({...s,keyboard_stats:{physical:[{code:0,count:100},{code:999,count:1471}]}});
  assert.deepEqual(order(),initial);
  assert.equal(layout.replacements,1);
  assert.equal(keyCells(a).find(cell=>cell.dataset.key==='A').lastElementChild.textContent,'100');
  a.window.receive(s);
  assert.deepEqual(order(),initial);
  assert.equal(layout.replacements,1);
  assert.equal(keyCells(a).find(cell=>cell.dataset.key==='A').lastElementChild.textContent,'100');
});
test('mini mode avoids full-page drawing and expansion catches up',()=>{
  const a=app(),s=snapshot();a.window.receiveView({compact:true});a.window.receive(s);
  assert.equal(a.get('mini-today').textContent,'120');
  assert.equal(a.get('trend-chart').replacements,0);
  assert.equal(a.get('heatmap').replacements,0);
  a.window.receive({...s,today:{keyboard:200,mouse:30}});
  a.window.receiveView({compact:false});
  assert.equal(a.get('today').textContent,'230');
  assert.equal(a.get('trend-chart').replacements,1);
});
test('language changes invalidate visible and deferred chart labels',()=>{
  const a=app(),s=snapshot();a.window.receive(s);a.navigate('settings');
  a.window.receiveView({locale:'zh-CN',language_preference:'system'});
  assert.equal(a.get('language-select').value,'system');
  assert.equal(a.get('trend-chart').replacements,1);
  a.navigate('overview');
  assert.equal(a.get('trend-chart').replacements,2);
  assert.equal(a.get('trend-chart').children[0].attributes['aria-label'],messages['zh-CN']['chart.aria']);
  a.window.receiveView({locale:'en',language_preference:'system'});
  assert.equal(a.get('trend-chart').replacements,3);
});
test('the calendar advances at local midnight even when counters are unchanged',()=>{
  const a=app(),s=snapshot();a.window.receive(s);
  assert.equal(a.get('heatmap').replacements,1);
  a.window.receive({...s,now:'2026-10-08T00:00:00-07:00'});
  assert.equal(a.get('heatmap').replacements,2);
  assert.match(a.get('calendar-range').textContent,/Oct 8, 2026/);
});
test('theme switching recolors current and deferred charts while preserving keyboard counts and rows',()=>{
  const a=app(),s=snapshot();a.window.receive(s);a.navigate('keys');
  const layout=a.get('keyboard-layout'),first=keyCells(a).find(cell=>cell.dataset.key==='A');
  const before=first.style.values['--key-bg'];
  a.window.receiveView({theme:'teal'});
  assert.equal(a.root.dataset.theme,'teal');assert.equal(a.get('theme-select').value,'teal');
  assert.notEqual(first.style.values['--key-bg'],before);assert.equal(layout.replacements,1);
  assert.equal(keyCells(a).find(cell=>cell.dataset.key==='A').lastElementChild.textContent,'100');
  a.navigate('overview');
  assert.equal(a.get('trend-chart').children[0].children.find(node=>node.attributes.fill).attributes.fill,Themes.get('teal').accent);
  a.window.receiveView({theme:'violet'});
  assert.equal(a.get('trend-chart').children[0].children.find(node=>node.attributes.fill).attributes.fill,Themes.get('violet').accent);
  assert.equal(a.get('today').textContent,'120');
});
test('a failed snapshot updates mini status, preserves last counts and clears after recovery',()=>{
  const a=app(),s=snapshot();a.window.receiveView({compact:true});a.window.receive(s);
  a.window.failure(messages.en['error.stats']);
  assert.equal(a.get('mini-status').textContent,messages.en['status.recording_error']);
  assert.equal(a.get('mini-today').textContent,'120');
  a.window.receiveView({compact:false});
  assert.equal(a.get('error-banner').hidden,false);
  a.window.receive({...s,today:{keyboard:102,mouse:20}});
  assert.equal(a.get('error-banner').hidden,true);
  assert.equal(a.get('mini-status').textContent,messages.en['status.recording']);
  assert.equal(a.get('today').textContent,'122');
});
test('grouped arrows retain unique per-key counts through refresh, theme and language changes on both platforms',()=>{
  for(const platform of ['macos','windows']){
    const a=app(platform),s=snapshot();
    s.keyboard_stats={physical:[{code:0,count:55},{code:123,count:11},{code:124,count:22},{code:125,count:33},{code:126,count:44}]};
    a.window.receive(s);a.navigate('keys');
    const layout=a.get('keyboard-layout'),cluster=layout.children[0].children[5].children.find(node=>node.className==='keyboard-arrow-cluster');
    assert.deepEqual(cluster.children.map(cell=>cell.dataset.key),['up','left','down','right']);
    assert.equal(new Set(keyCells(a).map(cell=>cell.dataset.key)).size,keyCells(a).length);
    const counts=()=>Object.fromEntries(cluster.children.map(cell=>[cell.dataset.key,cell.lastElementChild.textContent]));
    assert.deepEqual(counts(),{up:'44',left:'11',down:'33',right:'22'});assert.equal(keyCells(a).find(cell=>cell.dataset.key==='A').lastElementChild.textContent,'55');
    a.window.receive({...s,keyboard_stats:{physical:[...s.keyboard_stats.physical,{code:126,count:1}]}});
    a.window.receiveView({theme:'teal',locale:'zh-CN',language_preference:'system'});
    assert.equal(layout.replacements,1);assert.equal(layout.children[0].children[5].children.at(-1),cluster);
    assert.deepEqual(counts(),{up:'45',left:'11',down:'33',right:'22'});assert.equal(keyCells(a).find(cell=>cell.dataset.key==='A').lastElementChild.textContent,'55');
    assert.match(cluster.children[0].attributes['aria-label'],/45/);
  }
});

test('trend labels render as unscaled text with grouped integers and localized dates',()=>{
  const a=app(),s=snapshot();
  s.days=H.calendarDays([{day:'2026-10-07',counts:{keyboard:17000,mouse:5100}}],'2026-09-25','2026-10-08');
  a.window.receive(s);
  const chart=a.get('trend-chart'),[plot,yAxis,xAxis]=chart.children;
  assert.equal(plot.attributes.class,'trend-plot');
  assert.deepEqual(yAxis.children.map(label=>label.textContent),['25,000','20,000','15,000','10,000','5,000','0']);
  assert.deepEqual(xAxis.children.map(label=>label.children[0].textContent),['Sep 25','Sep 28','Oct 2','Oct 5','Oct 8']);
  assert.equal(plot.children.some(node=>node.attributes['text-anchor']),false);
  assert.ok(plot.children.filter(node=>node.attributes.fill).every(bar=>Number(bar.attributes.y)>=0));
  a.window.receiveView({locale:'zh-CN',language_preference:'system'});
  assert.equal(chart.children[2].children[0].children[0].textContent,'9月25日');
  assert.match(a.get('calendar-range').textContent,/2026年10月7日/);
});

test('weekly dates begin at the first recorded day and multi-year axes retain the year',()=>{
  const a=app(),s=snapshot();
  s.now='2026-03-08T12:00:00-07:00';
  s.history_days=[{day:'2025-12-05',counts:{keyboard:100,mouse:20}}];
  a.window.receive(s);a.navigate('history');
  const labels=a.get('history-chart').children[2].children;
  assert.equal(labels[0].children[0].textContent,'Dec 5');assert.equal(labels[0].children[1].textContent,'2025');
  assert.equal(labels.at(-1).children[1].textContent,'2026');
  assert.equal(a.get('history-table').children[0].children[0].textContent,'Dec 5, 2025');
  a.window.receive({...s,history_days:[{day:'2024-12-05',counts:{keyboard:100,mouse:20}}]});
  const months=a.get('history-chart').children[2].children;
  assert.equal(months[0].children[0].textContent,'Dec');assert.equal(months[0].children[1].textContent,'2024');
  assert.equal(months.at(-1).children[0].textContent,'Mar');assert.equal(months.at(-1).children[1].textContent,'2026');
});

function hourlyFixture(){
  const start=Date.parse('2026-11-02T00:37:15-08:00'),end=start+86400000,hour=3600000;
  const hours=[];
  for(let boundary=Math.floor(start/hour)*hour;boundary<end;boundary+=hour){
    hours.push({start_ms:Math.max(start,boundary),end_ms:Math.min(end,boundary+hour),counts:{keyboard:0,mouse:0},approximate:false});
  }
  hours[0].counts={keyboard:7,mouse:2};hours[24].counts={keyboard:3,mouse:1};
  return {...snapshot(),now:new Date(end).toISOString(),hourly:hours};
}

test('hourly chart retains partial edges, zero hours and keyboard/mouse counts in all eight languages',()=>{
  for(const locale of Object.keys(messages)){
    const a=app(),s=hourlyFixture(),i=createI18n(messages,locale);
    a.window.receiveView({locale,language_preference:locale});a.window.receive(s);
    const chart=a.get('hourly-chart'),plot=chart.children[0];
    assert.equal(plot.children.length,25);assert.equal(a.get('hourly-total').textContent,i.number(13));
    assert.equal(plot.children[1].children[0].style.height,'0%');
    assert.ok(parseFloat(plot.children[0].children[0].style.height)>parseFloat(plot.children[0].children[1].style.height));
    assert.match(plot.children[0].attributes['aria-label'],new RegExp(messages[locale]['common.keyboard']));
    plot.children[0].fire('mouseenter');
    assert.equal(a.get('hourly-detail').textContent,plot.children[0].attributes['aria-label']);
    assert.ok(a.get('hourly-detail').textContent.includes(i.number(7)));
    assert.equal(a.get('hourly-detail').textContent.includes('chart.'),false);
    const first=chart.children[2].children[0].children[0].textContent;
    assert.equal(first,i.date(s.hourly[0].start_ms,{hour:'2-digit',minute:'2-digit',hourCycle:'h23'}));
    assert.equal(chart.children[3].hidden,true);
    s.hourly.forEach(h=>h.counts={keyboard:0,mouse:0});a.window.receive(s);
    assert.equal(chart.children[3].hidden,false);assert.equal(chart.children[3].textContent,messages[locale]['common.empty']);
  }
});

test('hourly live refresh preserves focused bars, updates details and marks approximate imported data',()=>{
  const a=app(),s=hourlyFixture();a.window.receive(s);
  const chart=a.get('hourly-chart'),plot=chart.children[0],bar=plot.children[24],replacements=chart.replacements;
  bar.focus();bar.fire('focus');
  s.hourly[24].counts.mouse=6;s.hourly[24].end_ms+=2000;s.hourly[0].start_ms+=2000;s.hourly[0].approximate=true;
  a.window.receive(s);
  assert.equal(chart.replacements,replacements);assert.equal(chart.children[0],plot);
  assert.equal(a.context.document.activeElement,bar);
  assert.equal(a.get('hourly-detail').textContent,bar.attributes['aria-label']);
  assert.match(a.get('hourly-total').textContent,/^≈ /);
  assert.match(plot.children[0].attributes['aria-label'],/≈ /);
  bar.listeners.keydown({key:'ArrowLeft',preventDefault(){}});
  assert.equal(a.context.document.activeElement,plot.children[23]);
  bar.listeners.keydown({key:'Home',preventDefault(){}});
  assert.equal(a.context.document.activeElement,plot.children[0]);
  a.window.receiveView({compact:true});s.hourly[0].counts.keyboard=50;a.window.receive(s);
  assert.equal(chart.replacements,replacements);
  a.window.receiveView({compact:false});
  assert.match(plot.children[0].attributes['aria-label'],/50/);
});

test('hourly local times distinguish repeated DST hours and span the spring clock jump',()=>{
  const previous=process.env.TZ;
  try{
    process.env.TZ='America/Los_Angeles';
    for(const [start,repeat] of [['2026-11-01T00:00:00-07:00',true],['2026-03-08T00:00:00-08:00',false]]){
      const a=app(),s=snapshot(),base=Date.parse(start);
      s.hourly=Array.from({length:24},(_,index)=>({start_ms:base+index*3600000,end_ms:base+(index+1)*3600000,counts:{keyboard:1,mouse:0},approximate:false}));
      a.window.receive(s);
      const bars=a.get('hourly-chart').children[0].children;
      assert.equal(bars.length,24);
      if(repeat){
        assert.match(bars[1].attributes['aria-label'],/01:00/);assert.match(bars[2].attributes['aria-label'],/01:00/);
        assert.notEqual(bars[1].attributes['aria-label'],bars[2].attributes['aria-label']);
        assert.match(bars[1].attributes['aria-label'],/PDT/);assert.match(bars[2].attributes['aria-label'],/PST/);
      }else{
        assert.match(bars[1].attributes['aria-label'],/01:00.*03:00/);
        assert.match(bars[2].attributes['aria-label'],/03:00.*04:00/);
      }
    }
  }finally{if(previous===undefined)delete process.env.TZ;else process.env.TZ=previous;}
});


test('Sport is hidden and inactive by default until its control is explicitly enabled',()=>{
  const a=app();a.window.receive(snapshot());
  assert.equal(a.window.presentationView.sport_enabled,false);
  assert.equal(a.window.presentationView.sport_visible,false);
  assert.equal(a.get('sport-visible').checked,false);
  a.window.receiveView({compact:true});assert.equal(a.get('mini-sport').hidden,true);assert.equal(a.intervals.size,0);
  a.window.receiveView({sport_visible:true});assert.equal(a.get('mini-sport').hidden,false);assert.equal(a.intervals.size,0);
  a.window.receiveView({sport_enabled:true});assert.equal(a.intervals.size,1);
});

test('the thirty-day trend range uses thirty dates and survives refresh and language changes',()=>{
  const a=app(),s=snapshot();
  s.days=Array.from({length:90},(_,index)=>({day:H.addDays('2026-07-10',index),counts:{keyboard:index+1,mouse:1}}));
  a.window.receive(s);a.selectRange(30);
  const bars=()=>a.get('trend-chart').children[0].children.filter(node=>node.attributes.fill);
  assert.equal(bars().length,60);
  const hits=()=>a.get('trend-chart').children[0].children.filter(node=>node.attributes.class==='trend-hit');
  assert.equal(hits().length,30);assert.ok(hits()[0].attributes['data-tooltip'].includes('61'));
  s.days[89].counts.keyboard=999;a.window.receive(s);assert.equal(bars().length,60);
  a.window.receiveView({locale:'zh-CN',language_preference:'zh-CN'});assert.equal(bars().length,60);
  assert.ok(hits()[29].attributes['data-tooltip'].includes('999'));
  a.selectRange(14);assert.equal(bars().length,28);
  a.selectRange(90);assert.equal(bars().length,180);
});


test('desktop date fields use the in-app picker for markup and dynamically created fields',()=>{
  const {readdirSync}=require('node:fs');
  for(const file of readdirSync('ui').filter(name=>/\.(?:html|js)$/.test(name))){
    assert.doesNotMatch(readFileSync('ui/'+file,'utf8'),/\btype\s*=\s*["'`]date["'`]|setAttribute\(\s*['"]type['"]\s*,\s*['"]date['"]|\.showPicker\(/i,file);
  }
});

test('all three range filters edit independent drafts with the shared calendar',()=>{
  const a=app(),s=snapshot(),kept={};a.window.receive(s);
  for(const name of ['trend','calendar','history']){
    a.navigate(name==='history'?'history':'overview');
    const select=a.get(name+'-range-select'),editor=a.get(name+'-dates');
    const open=()=>{select.value='custom';select.fire('change');};
    open();
    const start=editor.children[0].children[1],end=editor.children[1].children[1];
    start.click();assert.equal(a.get('picker-title').textContent,messages.en['chart.from']);
    a.get('date-cal-title').click();shareMonthCell(a,'2026-09').click();shareCell(a,'2026-09-10').click();
    assert.equal(a.context.document.activeElement,start);
    end.click();assert.equal(shareCell(a,'2026-09-09'),undefined);
    a.get('date-cal-prev').click();assert.equal(shareCell(a,'2026-09-09').disabled,true);
    shareCell(a,'2026-09-12').click();
    assert.equal(select.value,'custom');
    a.window.receive(s);editor.fire('submit');
    assert.equal(select.value,'applied');assert.equal(editor.hidden,true);
    open();assert.match(dateLabel(start),/Sep 10/);assert.match(dateLabel(end),/Sep 12/);
    start.click();a.get('picker-today').click();assert.equal(dateLabel(start),dateLabel(end));
    end.click();a.get('picker-cancel').click();assert.equal(a.context.document.activeElement,end);
    editor.children[3].click();open();assert.match(dateLabel(start),/Sep 10/);assert.match(dateLabel(end),/Sep 12/);
    kept[name]=[dateLabel(start),dateLabel(end)];start.click();a.get('picker-cancel').click();
  }
  a.navigate('overview');
  const trend=a.get('trend-dates');a.get('trend-range-select').value='custom';a.get('trend-range-select').fire('change');
  assert.match(dateLabel(trend.children[0].children[1]),/Sep 10/,'another filter keeps its own draft');
  assert.deepEqual(kept,{trend:['Sep 10, 2026','Sep 12, 2026'],calendar:['Sep 10, 2026','Sep 12, 2026'],history:['Sep 10, 2026','Sep 12, 2026']});
});

test('the calendar dialog survives a live refresh, keeps focus and re-clamps its bounds',()=>{
  const a=app(),s=snapshot();a.window.receive(s);
  a.get('trend-range-select').value='custom';a.get('trend-range-select').fire('change');
  a.get('trend-dates').children[0].children[1].click();
  const focused=a.context.document.activeElement.dataset.day;
  assert.equal(shareCell(a,'2026-10-08').disabled,true);
  s.now='2026-10-09T00:05:00-07:00';a.window.receive(s);
  assert.equal(a.get('picker-overlay').hidden,false,'an open dialog stays open across snapshots');
  assert.equal(a.context.document.activeElement.dataset.day,focused,'focus stays on the browsed day');
  assert.equal(shareCell(a,'2026-10-09').disabled,undefined,'the refreshed bounds allow the new today');
  assert.equal(shareCell(a,'2026-10-10').disabled,true);
  a.get('picker-cancel').click();assert.equal(a.get('picker-overlay').hidden,true);
});

test('days before the first record are disabled inside a month that straddles the bound',()=>{
  const a=app(),s=snapshot();s.history_days.push({day:'2024-01-03',counts:{keyboard:40,mouse:3}});
  a.window.receive(s);a.navigate('share');a.get('share-date-trigger').fire('click');
  a.get('date-cal-title').fire('click');a.get('date-cal-year-prev').click();a.get('date-cal-year-prev').click();
  shareMonthCell(a,'2024-01').click();
  assert.equal(shareCell(a,'2024-01-01').disabled,true,'the first two January days precede the bound');
  assert.equal(shareCell(a,'2024-01-02').disabled,true);
  assert.equal(shareCell(a,'2024-01-03').disabled,undefined);
});

test('custom date editor hands control back to a quick range before it is applied',()=>{
  const a=app(),s=snapshot();
  s.days=Array.from({length:90},(_,index)=>({day:H.addDays('2026-07-10',index),counts:{keyboard:index+1,mouse:1}}));
  s.history_days=s.days.map(day=>({day:day.day,counts:day.counts}));
  a.window.receive(s);a.navigate('history');
  const select=a.get('history-range-select'),editor=a.get('history-dates');
  select.value='custom';select.fire('change');
  assert.equal(editor.hidden,false);assert.equal(select.value,'custom');
  select.value='30';select.fire('change');
  assert.equal(editor.hidden,true);assert.equal(select.value,'30');
  assert.equal(a.get('history-chart').children[0].children.filter(node=>node.attributes.class==='trend-hit').length,30);
  a.window.receive(s);assert.equal(select.value,'30');
  assert.equal(a.get('history-chart').children[0].children.filter(node=>node.attributes.class==='trend-hit').length,30);
});

test('Settings section links expand only on Settings and jump without navigating away',()=>{
  for(const platform of ['macos','windows']){
    const a=app(platform);a.window.receive(snapshot());a.navigate('settings');
    assert.equal(a.get('settings-subnav').hidden,false);
    assert.equal(a.get('settings-nav').attributes['aria-expanded'],'true');
    assert.equal(a.settingsLinks.find(b=>b.dataset.settingsSection==='capture-settings').hidden,platform==='windows');
    assert.equal(a.settingsLinks.find(b=>b.dataset.settingsSection==='handoff-settings').hidden,true);
    a.jumpTo('storage-settings');
    assert.equal(a.get('page-title').textContent,messages.en['page.settings']);
    assert.equal(a.get('storage-settings').scrolled.block,'start');
    assert.equal(a.settingsLinks.find(b=>b.dataset.settingsSection==='storage-settings').attributes['aria-current'],'location');
    a.window.receiveView({locale:'ja',language_preference:'ja'});a.window.receive(snapshot());
    assert.equal(a.settingsLinks.find(b=>b.dataset.settingsSection==='storage-settings').attributes['aria-current'],'location');
    a.navigate('overview');assert.equal(a.get('settings-subnav').hidden,true);
    assert.equal(a.get('settings-nav').attributes['aria-expanded'],'false');
  }
});

test('Settings links track conditional groups and respect reduced motion',()=>{
  const a=app('macos',false,true);const s=snapshot();s.setup_pending=true;
  a.window.receive(s);a.navigate('settings');
  assert.equal(a.settingsLinks.find(b=>b.dataset.settingsSection==='handoff-settings').hidden,false);
  a.jumpTo('handoff-settings');assert.equal(a.get('handoff-settings').scrolled.behavior,'auto');
  s.setup_pending=false;s.source_mode=true;a.window.receive(s);
  assert.equal(a.settingsLinks.find(b=>b.dataset.settingsSection==='handoff-settings').hidden,true);
  assert.equal(a.settingsLinks.find(b=>b.dataset.settingsSection==='capture-settings').hidden,true);
  assert.equal(a.settingsLinks[0].attributes['aria-current'],'location');
});

test('About & feedback is a standalone page with its own sidebar entry',()=>{
  const a=app();a.window.receive(snapshot());
  a.navigate('settings');assert.equal(a.get('about').hidden,true);
  a.navigate('about');
  assert.equal(a.get('page-title').textContent,messages.en['page.about']);
  assert.equal(a.get('page-description').textContent,messages.en['page.about.description']);
  assert.equal(a.get('page-description').hidden,false);
  assert.equal(a.get('about').hidden,false);
  assert.equal(a.get('settings').hidden,true);
  assert.equal(a.get('settings-subnav').hidden,true);
  assert.equal(a.get('settings-nav').attributes['aria-expanded'],'false');
  assert.equal(a.get('about-nav').attributes['aria-current'],'page');
  a.navigate('overview');assert.equal(a.get('about-nav').attributes['aria-current'],'false');
});

test('time zone choices persist across locale changes and stale-zone snapshots are ignored',()=>{
  const a=app(),sent=[];a.window.ipc.postMessage=m=>sent.push(JSON.parse(m));
  const s=snapshot();s.timezone='system';s.now='2026-11-04T00:30:00Z';a.window.receive(s);
  a.window.receiveView({timezone:'Asia/Shanghai',timezones:['UTC','Asia/Shanghai','not/a-zone']});
  assert.deepEqual(a.get('timezone-select').children.map(o=>o.value),['system','UTC','Asia/Shanghai']);
  const option=a.get('timezone-select').children[1];
  a.window.receiveView({pinned:false,timezones:['UTC','Asia/Shanghai','not/a-zone']});
  assert.equal(a.get('timezone-select').children[1],option);
  const zoned={...s,timezone:'Asia/Shanghai',now:'2026-11-04T08:30:00+08:00',today:{keyboard:17,mouse:3}};
  a.window.receive(zoned);assert.equal(a.get('today').textContent,'20');
  a.window.receive({...s,today:{keyboard:9999,mouse:0}});assert.equal(a.get('today').textContent,'20');
  a.window.receiveView({locale:'fr',language_preference:'fr'});
  assert.equal(a.get('timezone-select').value,'Asia/Shanghai');
  a.get('timezone-select').value='system';a.get('timezone-select').fire('change');
  assert.deepEqual(sent.pop(),{action:'timezone',timezone:'system'});
  a.window.receiveView({timezone:'system'});a.window.receive(s);
  assert.equal(a.get('timezone-select').value,'system');
  for(const [locale,label] of [['de','Systemzeitzone'],['es','Zona horaria del sistema']]){
    a.window.receiveView({locale,language_preference:locale});
    assert.equal(a.get('timezone-select').children[0].textContent,label);
    assert.equal(a.get('timezone-select').value,'system');
    assert.notEqual(label,messages[locale]['language.system']);
  }
});

test('manual checks remain available and an offered update never installs without a click',()=>{
  for(const platform of ['macos','windows']){
    const a=app(platform),sent=[];a.window.ipc.postMessage=m=>sent.push(JSON.parse(m));
    a.window.receiveUpdateState({status:'idle',current:'0.2.0'});assert.equal(sent.length,0);
    a.get('check-updates').fire();assert.deepEqual(sent.pop(),{action:'check_updates'});
    a.window.receiveUpdateState({status:'checking'});a.get('check-updates').fire();assert.equal(sent.length,0);
    a.window.receiveUpdateState({status:'available',version:'0.2.1',can_install:true});assert.equal(sent.length,0);
    assert.equal(a.get('check-updates').textContent,messages.en['update.install']);
    assert.equal(a.get('update-details').hidden,false);
    assert.equal(a.get('header-update').hidden,false);
    assert.match(a.get('header-update').title,/0\.2\.1/);
    a.get('header-update').fire();assert.deepEqual(sent.pop(),{action:'install_update'});
    a.window.receiveUpdateState({status:'current',version:null});
    assert.equal(a.get('header-update').hidden,true);
    a.get('check-updates').fire();assert.deepEqual(sent.pop(),{action:'check_updates'});
  }
});
test('Mini offers update and restart or a persisted three-day deferral',()=>{
  const a=app(),sent=[];a.window.ipc.postMessage=m=>sent.push(JSON.parse(m));
  a.window.receiveView({compact:true});
  a.window.receiveUpdateState({status:'ready',version:'0.4.3',can_install:true,automatic:true});
  assert.equal(a.get('mini-update').hidden,false);
  assert.equal(a.get('mini-update-title').textContent,'Version 0.4.3 is ready');
  a.get('mini-update').fire();assert.equal(a.get('mini-update-panel').hidden,false);
  a.get('mini-update-install').fire();assert.deepEqual(sent.pop(),{action:'install_update'});

  a.context.setTimeout=()=>1;a.context.clearTimeout=()=>{};
  a.window.receiveUpdateState({status:'ready',version:'0.4.4',can_install:true});
  a.get('mini-update').fire();a.get('mini-update-defer').fire();
  assert.deepEqual(sent.pop(),{action:'defer_update',version:'0.4.4'});
  assert.equal(a.get('mini-update').hidden,true);
  a.window.receiveUpdateState({status:'ready',version:'0.4.5',can_install:true});
  assert.equal(a.get('mini-update').hidden,false,'a newer version is not hidden by the old deferral');
});
test('demo leaderboard role stays selectable and local across refreshes and languages',()=>{
  const a=app(),sent=[];a.window.ipc.postMessage=message=>sent.push(JSON.parse(message));
  const demo=period=>({profile:{joined:true,nickname:'Luo',member_id:'demo',role:'developer',demo:true},board:{period,entries:[
    {rank:1,member_id:'demo',nickname:'Luo',role:'developer',keyboard:10,mouse:2,total:12,is_self:true}
  ],starts_on:'2026-11-16',ends_on:'2026-11-16',self_rank:1}});
  a.window.receiveLeaderboard(demo('today'));a.window.receiveLeaderboard(demo('today'));sent.length=0;
  const select=a.get('leaderboard-role-edit');
  assert.equal(select.disabled,false);assert.equal(select.options.length,20);
  select.value='designer';select.fire('change');
  assert.equal(sent.length,0,'demo changes never call the profile API');
  assert.equal(a.get('leaderboard-rows').children[0].children[1].children[0].children[2].textContent,'Designer');
  a.leaderboardPeriods[1].fire();assert.deepEqual(sent.pop(),{action:'leaderboard',period:'week',page:1,request_id:2});
  a.window.receiveLeaderboard(demo('week'));
  assert.equal(select.value,'designer','a demo refresh keeps the current session choice');
  a.window.receiveView({locale:'zh-CN',language_preference:'zh-CN'});
  assert.equal(select.value,'designer');
  assert.equal(a.get('leaderboard-rows').children[0].children[1].children[0].children[2].textContent,'设计师');
});
test('leaderboard honors use separate daily and weekly activity ranges',()=>{
  const a=app(),sent=[];a.window.ipc.postMessage=message=>sent.push(JSON.parse(message));
  const totals=[70000,69999,52500,52499,35000,34999,21000,20999,7000,6999,5000,3000,1000,0,-1];
  const titles=['Workhorse Supreme','Aggressive','Officially a Workhorse','Dedicated','Steady','Focused'];
  const board=period=>({profile:{joined:false},board:{period,entries:totals.map((total,index)=>({rank:index+1,member_id:'member-'+index,nickname:'Member '+index,role:'other',keyboard:total,mouse:0,total})),starts_on:'2026-11-16',ends_on:'2026-11-16',page:1,total_pages:1,total_entries:totals.length}});
  const honorLabel=row=>row.children[2].children[0].children[1].textContent;
  a.window.receiveLeaderboard(board('today'));
  const todayRows=a.get('leaderboard-rows').children;
  assert.equal(honorLabel(todayRows[0]),'Workhorse Supreme');
  assert.equal(honorLabel(todayRows[3]),'Workhorse Supreme');
  assert.equal(honorLabel(todayRows[4]),'Workhorse Supreme');
  a.leaderboardPeriods[1].fire();
  a.window.receiveLeaderboard(1,board('week'));
  const weekRows=a.get('leaderboard-rows').children;
  assert.deepEqual(weekRows.map(honorLabel),['Workhorse Supreme','Senior Workhorse','Senior Workhorse','Officially a Workhorse','Officially a Workhorse','Slacking in Style','Slacking in Style','Play Mode: On!','Play Mode: On!','Off Work Today?','Off Work Today?','Off Work Today?','Off Work Today?','Off Work Today?','Off Work Today?']);
  assert.equal(honorLabel(weekRows[9]),'Off Work Today?');
  a.window.receiveLeaderboard({...board('unknown'),board:{...board('unknown').board,entries:[{rank:1,member_id:'x',nickname:'X',total:5000}]}});
  assert.equal(honorLabel(a.get('leaderboard-rows').children[0]),'Workhorse Supreme','unknown periods use daily thresholds');
});
test('configured leaderboard honor boundaries apply on all loaded pages',()=>{
  const a=app();
  const rules=[{min:0,title:'起步'},{min:10,title:'轻快'}];
  const state=(period,page,totals,honor_rules)=>({profile:{joined:false},board:{period,page,total_pages:2,honor_rules,entries:totals.map((total,index)=>({rank:(page-1)*20+index+1,member_id:`page-${page}-${index}`,nickname:'Member',role:'other',keyboard:total,mouse:0,total}))}});
  const badges=()=>a.get('leaderboard-rows').children.map(row=>row.children[2].children[0]);
  const labels=()=>badges().map(badge=>badge.children[1].textContent);
  a.window.receiveLeaderboard(state('today',1,[11,10,9],rules));
  assert.deepEqual(labels(),['轻快','轻快','起步']);
  assert.match(badges()[1].attributes['aria-label'],/轻快/);
  a.window.receiveLeaderboard(state('today',2,[8],[rules[0],{min:11,title:'新档'}]));
  assert.deepEqual(labels(),['新档','起步','起步','起步']);
  a.window.receiveLeaderboardBackground(1,state('today',1,[11],[{min:0,title:'已更新'}]));
  assert.deepEqual(labels(),['已更新','已更新','已更新','已更新']);
  a.leaderboardPeriods[1].fire();
  a.window.receiveLeaderboard(state('week',1,[50,49],[{min:0,title:'周起步'},{min:50,title:'周达人'}]));
  assert.deepEqual(labels(),['周达人','周起步']);
  a.window.receiveLeaderboard(state('week',1,[50],[{min:0,title:'周起步'},{min:0,title:'重复'}]));
  assert.deepEqual(labels(),['Off Work Today?']);
});
test('uploaded leaderboard avatars never retain default initials',()=>{
  const a=app();
  a.window.receiveLeaderboard({profile:{joined:true,nickname:'Luo',member_id:'self'},board:{period:'today',entries:[
    {rank:1,member_id:'self',nickname:'Luo',avatar:{url:null,initial:'L',color:'#123'},keyboard:1,mouse:2,total:3,is_self:true},
    {rank:2,member_id:'photo',nickname:'Photo',avatar:{url:'https://example.com/avatar.png',initial:'P',color:'#456'},keyboard:1,mouse:1,total:2}
  ],starts_on:'2026-11-16',ends_on:'2026-11-16',self_rank:1}});
  const rows=a.get('leaderboard-rows').children;
  const fallback=rows[0].children[1].children[0].children[0];
  const uploaded=rows[1].children[1].children[0].children[0];
  assert.equal(fallback.textContent,'L');assert.equal(fallback.dataset.avatar,'default');
  assert.equal(uploaded.textContent,'');assert.equal(uploaded.dataset.avatar,'image');
  assert.match(uploaded.style.backgroundImage,/avatar\.png/);
});
test('legacy leaderboard totals and activity controls remain compatible during API rollout',()=>{
  const a=app(),sent=[];a.window.ipc.postMessage=message=>sent.push(JSON.parse(message));
  const board={period:'today',entries:[
    {rank:1,member_id:'self',nickname:'Luo',avatar:{url:null,initial:'L',color:'#123'},keyboard:4,mouse:2,total:6,is_self:true},
    {rank:2,member_id:'other',nickname:'Mika',avatar:{url:null,initial:'M',color:'#456'},keyboard:2,mouse:1,total:3}
  ],starts_on:'2026-11-16',ends_on:'2026-11-16',self_rank:1};
  const legacy={profile:{joined:true,nickname:'Luo',member_id:'self'},board};
  a.window.receiveLeaderboard(legacy);a.window.receiveLeaderboard(legacy);sent.length=0;
  assert.equal(a.get('leaderboard-count').textContent,'2 / 2 shown');
  assert.equal(a.get('leaderboard-visibility-row').hidden,true);
  a.get('leaderboard-rows').children[1].fire();
  assert.equal(sent.length,0,'legacy rows do not open an endpoint the old API does not have');

  a.window.receiveLeaderboard({profile:{...legacy.profile,activity_supported:true,activity_visible:false},board:{...board,page:1,page_size:20,total_entries:2,total_pages:1}});
  assert.equal(a.get('leaderboard-visibility-row').hidden,false);
  a.get('leaderboard-rows').children[1].fire();
  assert.deepEqual(sent.pop(),{action:'leaderboard_activity',member_id:'other',days:30,request_id:1});
  a.get('leaderboard-visibility').checked=true;a.get('leaderboard-visibility').fire('change');
  assert.equal(sent.length,0,'visibility is not enabled before confirmation');
  assert.equal(a.get('leaderboard-confirm-overlay').hidden,false);
  assert.equal(a.get('leaderboard-confirm-title').textContent,messages.en['leaderboard.visibility_confirm_title']);
  a.get('leaderboard-confirm-cancel').fire();
  assert.equal(a.get('leaderboard-visibility').checked,false,'cancelling restores the saved visibility');
  a.get('leaderboard-visibility').checked=true;a.get('leaderboard-visibility').fire('change');
  a.get('leaderboard-confirm-submit').fire();
  assert.deepEqual(sent.pop(),{action:'leaderboard_visibility',visible:true,request_id:2});
  a.window.receiveLeaderboardVisibility(2,{activity_visible:true});
  a.get('leaderboard-visibility').checked=false;a.get('leaderboard-visibility').fire('change');
  assert.equal(a.get('leaderboard-confirm-overlay').hidden,true,'disabling visibility needs no confirmation');
  assert.deepEqual(sent.pop(),{action:'leaderboard_visibility',visible:false,request_id:3});
});
test('Scoop-managed updates keep checks and localized guidance without sending install requests',()=>{
  for(const locale of Object.keys(messages)){
    const a=app('windows'),sent=[];a.window.ipc.postMessage=m=>sent.push(JSON.parse(m));
    a.window.receiveView({locale,language_preference:locale});
    a.window.receiveUpdateState({status:'available',current:'0.2.1',version:'9.9.9',can_install:true,update_command:'scoop update clickpulse'});
    assert.equal(a.get('check-updates').textContent,messages[locale]['update.check']);
    assert.equal(a.get('update-managed').hidden,false);
    assert.ok(a.get('update-managed').textContent.includes('scoop update clickpulse'));
    assert.equal(a.get('automatic-updates').disabled,false);
    a.get('check-updates').fire();assert.deepEqual(sent.pop(),{action:'check_updates'});
    a.get('update-details').fire();assert.deepEqual(sent.pop(),{action:'update_release'});
    a.window.receiveUpdateAvailable('9.9.9');assert.equal(a.get('toast').textContent,messages[locale]['update.found_managed']);
    assert.ok(!a.get('toast').textContent.includes('scoop update clickpulse'),'the update command is shown only in Settings');
    assert.equal(sent.length,0);
    a.window.receiveUpdateState({status:'current'});assert.equal(a.get('update-managed').hidden,false);
    a.window.receiveUpdateState({status:'available',can_install:true,update_command:null});
    assert.equal(a.get('update-managed').hidden,true);
    a.get('check-updates').fire();assert.deepEqual(sent.pop(),{action:'install_update'});
  }
});
test('leaderboard server errors show an actionable localized reason instead of an HTTP status',()=>{
  const a=app();
  a.window.receiveLeaderboardError('leaderboard_server_invalid_stats');
  assert.equal(a.get('leaderboard-error').textContent,messages.en['leaderboard.error.invalid_stats']);
  assert.equal(a.get('leaderboard-error').hidden,false);
  a.window.receiveLeaderboardError('leaderboard_server_unmapped');
  assert.equal(a.get('leaderboard-error').textContent,messages.en['leaderboard.error.server']);
  a.window.receiveLeaderboardError('http status: 400');
  assert.equal(a.get('leaderboard-error').textContent,messages.en['leaderboard.error.server']);
  a.window.receiveLeaderboardError('network offline');
  assert.equal(a.get('leaderboard-error').textContent,'network offline');
});
test('leaderboard recovery form switches modes and displays one-time recovery codes after joining',()=>{
  const a=app();
  const newForm=a.get('leaderboard-join-new-form'),recoverForm=a.get('leaderboard-join-recover-form');
  a.leaderboardJoinModes[1].fire();
  assert.ok(newForm.hidden);assert.ok(!recoverForm.hidden);
  a.leaderboardJoinModes[0].fire();
  assert.ok(!newForm.hidden);assert.ok(recoverForm.hidden);
  a.window.receiveLeaderboard({
    profile:{joined:true,member_id:'self',nickname:'Luo',role:'other',activity_supported:false},
    board:{period:'today',page:1,total_pages:1,total_entries:0,entries:[]},
    recovery_codes:['RC_alpha1234567890123456','RC_beta12345678901234567']
  });
  const card=a.get('leaderboard-recovery-codes'),list=a.get('leaderboard-recovery-list');
  assert.ok(!card.hidden);assert.equal(list.children.length,2);
  assert.equal(list.children[0].textContent,'RC_alpha1234567890123456');
});
test('existing leaderboard members can replace recovery codes after confirmation',()=>{
  const a=app(),sent=[];a.window.ipc.postMessage=message=>sent.push(JSON.parse(message));
  a.window.receiveLeaderboard({profile:{joined:true,nickname:'Legacy',member_id:'member'},board:{period:'today',page:1,total_pages:1,total_entries:0,entries:[]}});
  sent.length=0;a.get('leaderboard-recovery-regenerate').fire();
  assert.equal(sent.length,0);assert.equal(a.get('leaderboard-confirm-overlay').hidden,false);
  assert.equal(a.get('leaderboard-confirm-title').textContent,messages.en['leaderboard.recovery_regenerate_confirm_title']);
  a.get('leaderboard-confirm-submit').fire();
  assert.deepEqual(sent[0],{action:'leaderboard_recovery_codes',request_id:2});
});
test('joined members list their devices and revoke any device except the current one',()=>{
  const a=app(),sent=[];a.window.ipc.postMessage=message=>sent.push(JSON.parse(message));
  a.window.receiveLeaderboard({profile:{joined:true,nickname:'Luo',member_id:'member'},board:{period:'today',page:1,total_pages:1,total_entries:0,entries:[]}});
  assert.deepEqual(sent[0],{action:'leaderboard_devices',request_id:1});
  assert.equal(a.get('leaderboard-devices-list').children.length,0,'list is empty until the device list arrives');
  sent.length=0;
  a.window.receiveLeaderboardDevices({devices:[
    {id:'dev-1',name:'Windows',created_at:'2026-11-01T00:00:00.000Z',last_seen_at:'2026-11-25T00:00:00.000Z',current:true},
    {id:'dev-2',name:'MacBook',created_at:'2026-11-02T00:00:00.000Z',last_seen_at:'2026-11-10T00:00:00.000Z',current:false}
  ]});
  const list=a.get('leaderboard-devices-list');
  assert.equal(a.get('leaderboard-devices').hidden,false);
  assert.equal(list.children.length,2);
  assert.equal(list.children[0].children.length,1,'current device has no revoke button');
  assert.match(list.children[0].children[0].children[1].textContent,new RegExp(messages.en['leaderboard.device_current']));
  assert.equal(list.children[1].children.length,2,'non-current device exposes a revoke button');
  assert.equal(list.children[1].children[1].textContent,messages.en['leaderboard.device_revoke']);
  sent.length=0;list.children[1].children[1].fire();
  assert.equal(sent.length,0,'revoke asks for confirmation first');
  assert.equal(a.get('leaderboard-confirm-overlay').hidden,false);
  assert.equal(a.get('leaderboard-confirm-title').textContent,messages.en['leaderboard.device_revoke_confirm_title']);
  assert.match(a.get('leaderboard-confirm-description').textContent,/MacBook/);
  a.get('leaderboard-confirm-submit').fire();
  assert.deepEqual(sent[0],{action:'leaderboard_revoke_device',device_id:'dev-2',request_id:2});
});
test('public leaderboard activity fills missing dates and renders a heatmap before daily bars',()=>{
  const a=app(),sent=[];a.window.ipc.postMessage=message=>sent.push(JSON.parse(message));
  a.window.receiveLeaderboard({
    profile:{joined:true,member_id:'self',nickname:'Self',activity_supported:true},
    board:{period:'today',page:1,total_pages:1,total_entries:1,entries:[{member_id:'member-a',nickname:'Member A',role:'other',keyboard:12,mouse:5,total:17,avatar:{initial:'A',color:'#123'}}]}
  });
  sent.length=0;a.get('leaderboard-rows').children[0].fire();
  const request=sent.pop();
  a.window.receiveLeaderboardActivity(request.request_id,{
    start_day:'2026-11-02',end_day:'2026-11-08',
    days:[
      {day:'2026-11-02',keyboard:10,mouse:2,total:12},
      {day:'2026-11-08',keyboard:4,mouse:1,total:5}
    ]
  });
  const body=a.get('leaderboard-activity-body');
  assert.equal(body.children.length,2);
  assert.equal(body.children[0].className,'leaderboard-activity-heatmap');
  assert.equal(body.children[0].children[0].children.length,7);
  assert.equal(body.children[1].className,'leaderboard-activity-chart');
  assert.equal(body.children[1].children.length,7);
  assert.match(body.children[0].children[0].children[0].dataset.tooltip,/2026-11-02/);
  assert.match(body.children[0].children[0].children[3].dataset.tooltip,/2026-11-05/);
});
test('leaderboard activity ignores stale and closed-dialog responses',()=>{
  const a=app(),sent=[];a.window.ipc.postMessage=message=>sent.push(JSON.parse(message));
  a.window.receiveLeaderboard({
    profile:{joined:true,member_id:'self',nickname:'Self',activity_supported:true},
    board:{period:'today',page:1,total_pages:1,total_entries:2,entries:[
      {member_id:'member-a',nickname:'Member A',role:'other',keyboard:12,mouse:5,total:17,avatar:{initial:'A',color:'#123'}},
      {member_id:'member-b',nickname:'Member B',role:'other',keyboard:11,mouse:4,total:15,avatar:{initial:'B',color:'#456'}}
    ]}
  });
  sent.length=0;
  a.get('leaderboard-rows').children[0].fire();const first=sent.pop();
  a.get('leaderboard-rows').children[1].fire();const second=sent.pop();
  assert.ok(second.request_id>first.request_id);
  a.window.receiveLeaderboardActivity(second.request_id,{start_day:'2026-11-08',end_day:'2026-11-08',days:[{day:'2026-11-08',keyboard:2,mouse:1,total:3}]});
  const body=a.get('leaderboard-activity-body');
  const currentTooltip=()=>body.children[0].children[0].children.find(child=>child.dataset.tooltip)?.dataset.tooltip;
  assert.match(currentTooltip(),/2026-11-08/);
  a.window.receiveLeaderboardActivity(first.request_id,{start_day:'2026-11-07',end_day:'2026-11-07',days:[{day:'2026-11-07',keyboard:9,mouse:9,total:18}]});
  assert.match(currentTooltip(),/2026-11-08/,'older response cannot replace the current member');
  a.get('leaderboard-activity-close').fire();
  a.window.receiveLeaderboardActivityError(second.request_id,'activity_private');
  assert.match(currentTooltip(),/2026-11-08/,'closed activity dialog ignores in-flight responses');
});
test('leaderboard join and leave use an in-app confirmation dialog before sending requests',()=>{
  const a=app(),sent=[];a.window.ipc.postMessage=message=>sent.push(JSON.parse(message));
  a.get('leaderboard-invite').value='CP_fixture';a.get('leaderboard-nickname').value='Luo';
  a.get('leaderboard-join-button').fire();
  assert.equal(sent.length,0);assert.equal(a.get('leaderboard-confirm-overlay').hidden,false);
  assert.equal(a.get('leaderboard-confirm-title').textContent,messages.en['leaderboard.join_confirm_title']);
  assert.match(a.get('leaderboard-confirm-description').textContent,/Luo/);
  a.get('leaderboard-confirm-submit').fire();
  assert.equal(sent[0].action,'leaderboard_join');assert.equal(sent[0].invite_code,'CP_fixture');
  a.window.receiveLeaderboard({profile:{joined:true,nickname:'Luo',member_id:'member'},board:{entries:[],starts_on:'2026-11-16',ends_on:'2026-11-16'}});
  sent.length=0;a.get('leaderboard-leave').fire();
  assert.equal(sent.length,0);assert.equal(a.get('leaderboard-confirm-title').textContent,messages.en['leaderboard.leave_confirm_title']);
  a.get('leaderboard-confirm-cancel').fire();assert.equal(sent.length,0);
  a.get('leaderboard-leave').fire();a.get('leaderboard-confirm-submit').fire();assert.equal(sent[0].action,'leaderboard_leave');
});

test('leaderboard period changes preserve old rows while loading and nickname edits save through the existing API',()=>{
  const a=app(),sent=[];a.window.ipc.postMessage=message=>sent.push(JSON.parse(message));
  const today={profile:{joined:true,nickname:'Luo',member_id:'self'},board:{period:'today',entries:[{rank:1,member_id:'self',nickname:'Luo',keyboard:10,mouse:2,total:12,is_self:true}],starts_on:'2026-11-16',ends_on:'2026-11-16',self_rank:1}};
  a.window.receiveLeaderboard(today);
  a.window.receiveLeaderboard(today);sent.length=0;
  assert.equal(a.get('leaderboard-rows').children.length,1);
  a.leaderboardPeriods[1].fire();
  assert.deepEqual(sent.pop(),{action:'leaderboard',period:'week',page:1,request_id:2});
  assert.equal(a.get('leaderboard-rows').children.length,1,'the previous board remains visible until the response arrives');
  assert.equal(a.get('leaderboard-period-segments').dataset.period,'week');
  a.window.receiveLeaderboard({...today,board:{...today.board,period:'week',starts_on:'2026-11-10'}});
  a.get('leaderboard-name-edit').fire();
  assert.equal(a.get('leaderboard-name-form').hidden,false);assert.equal(a.get('leaderboard-name-input').value,'Luo');
  a.get('leaderboard-name-input').value='Luo Yang';a.get('leaderboard-name-save').fire();
  assert.deepEqual(sent.pop(),{action:'leaderboard_rename',nickname:'Luo Yang',period:'week',request_id:3});
  a.window.receiveLeaderboard({profile:{...today.profile,nickname:'Luo Yang'},board:{...today.board,period:'week',entries:[]}});
  assert.equal(a.get('leaderboard-name-form').hidden,true);assert.equal(a.get('leaderboard-profile-name').textContent,'Luo Yang');
  a.get('leaderboard-name-edit').fire();a.get('leaderboard-name-input').value='Taken';a.get('leaderboard-name-save').fire();a.window.receiveLeaderboardError('Nickname is already in use');
  assert.equal(a.get('leaderboard-name-form').hidden,false,'a failed rename stays editable');assert.equal(a.get('leaderboard-name-input').disabled,false);
});

test('cumulative leaderboard drops honors, explains its scope and never borrows dated totals',()=>{
  const a=app(),sent=[];a.window.ipc.postMessage=message=>sent.push(JSON.parse(message));
  const entries=[
    {rank:1,member_id:'other',nickname:'Mika',role:'other',keyboard:9,mouse:1,total:10},
    {rank:2,member_id:'self',nickname:'Luo',role:'developer',keyboard:4,mouse:2,total:6,is_self:true}
  ];
  const state=(period,extra={})=>({profile:{joined:true,nickname:'Luo',member_id:'self'},board:{period,page:1,total_pages:1,total_entries:2,self_rank:2,starts_on:period==='all'?null:'2026-11-16',ends_on:period==='all'?null:'2026-11-16',entries,...extra}});
  a.window.receiveLeaderboard(state('today'));a.window.receiveLeaderboard(state('today'));
  assert.equal(a.get('leaderboard-honor-column').hidden,false);
  assert.equal(a.get('leaderboard-honor-note').hidden,false);
  assert.equal(a.get('leaderboard-rows').children[0].children.length,6);
  a.leaderboardPeriods[2].fire();sent.length=0;
  assert.equal(a.get('leaderboard-period-segments').dataset.period,'all');
  assert.equal(a.get('leaderboard-board').dataset.period,'all');
  assert.equal(a.get('leaderboard-honor-column').hidden,true);
  assert.equal(a.get('leaderboard-honor-note').hidden,true);
  assert.equal(a.get('leaderboard-rows').children.length,0,'dated totals are never shown under the cumulative label');
  assert.equal(a.get('leaderboard-range').textContent,messages.en['leaderboard.all_range']);
  assert.equal(a.leaderboardPeriods[2].attributes['aria-pressed'],'true');
  assert.equal(a.leaderboardPeriods[1].attributes['aria-pressed'],'false');
  a.window.receiveLeaderboard(state('all'));
  const rows=a.get('leaderboard-rows').children;
  assert.equal(rows.length,2);
  assert.equal(rows[0].children.length,5,'the honor cell is removed for every row');
  assert.equal(rows[0].children[2].textContent,'9','keyboard follows the member column');
  assert.equal(a.get('leaderboard-range').textContent,messages.en['leaderboard.all_range']);
  assert.equal(a.get('leaderboard-sync-status').textContent,'Current rank: #2');
  assert.equal(a.get('leaderboard-count').textContent,'2 / 2 shown');
  a.leaderboardPeriods[1].fire();
  assert.equal(a.get('leaderboard-rows').children.length,0,'cumulative totals do not stand in for a dated board');
});

test('a failed cumulative request reports inside the board instead of claiming nobody synced',()=>{
  const a=app(),sent=[];a.window.ipc.postMessage=message=>sent.push(JSON.parse(message));
  const entries=[{rank:1,member_id:'self',nickname:'Luo',role:'developer',keyboard:4,mouse:2,total:6,is_self:true}];
  const today={profile:{joined:true,nickname:'Luo',member_id:'self'},board:{period:'today',page:1,total_pages:1,total_entries:1,self_rank:1,starts_on:'2026-11-16',ends_on:'2026-11-16',entries,honor_rules:null,devices:[]}};
  a.window.receiveLeaderboard(today);a.window.receiveLeaderboard(today);a.leaderboardPeriods[2].fire();const requestId=sent[sent.length-1].request_id;
  a.window.receiveLeaderboardError(requestId,'leaderboard_server_rate_limited');
  assert.equal(a.get('leaderboard-rows').children.length,0);
  assert.equal(a.get('leaderboard-empty').hidden,false,'the failure is reported where the reader is looking');
  assert.equal(a.get('leaderboard-empty').textContent,messages.en['leaderboard.error.rate_limited']);
  assert.equal(a.get('leaderboard-count').textContent,'');
  assert.equal(a.get('leaderboard-error').hidden,true,'the page-level alert does not repeat the same failure');
  a.window.receiveLeaderboard({profile:{joined:true,nickname:'Luo',member_id:'self'},board:{period:'all',page:1,total_pages:0,total_entries:0,self_rank:null,starts_on:null,ends_on:null,entries:[],honor_rules:null,devices:[]}});
  assert.equal(a.get('leaderboard-empty').textContent,messages.en['leaderboard.empty'],'a real empty answer restores the empty copy');
  assert.equal(a.get('leaderboard-empty').hidden,false);
  assert.equal(a.get('leaderboard-count').textContent,'0 / 0 shown');
});
test('a server without the cumulative board hides the tab instead of failing every click',()=>{
  const a=app(),sent=[];a.window.ipc.postMessage=message=>sent.push(JSON.parse(message));
  const today={profile:{joined:true,nickname:'Luo',member_id:'self'},board:{period:'today',page:1,total_pages:1,total_entries:1,self_rank:1,starts_on:'2026-11-16',ends_on:'2026-11-16',entries:[{rank:1,member_id:'self',nickname:'Luo',role:'developer',keyboard:4,mouse:2,total:6,is_self:true}],honor_rules:null,devices:[]}};
  a.window.receiveLeaderboard(today);a.window.receiveLeaderboard(today);
  a.leaderboardPeriods[2].fire();const requestId=sent[sent.length-1].request_id;
  assert.equal(sent[sent.length-1].period,'all');
  a.window.receiveLeaderboardError(requestId,'leaderboard_server_invalid_request');
  assert.equal(a.leaderboardPeriods[2].hidden,true,'the unsupported tab is removed');
  assert.equal(a.get('leaderboard-period-segments').dataset.count,'2','the strip keeps two equal segments');
  assert.equal(a.get('leaderboard-period-segments').dataset.period,'today','the reader lands on a board that works');
  assert.equal(a.get('leaderboard-board').dataset.period,'today');
  assert.equal(sent[sent.length-1].period,'today','the supported board is requested immediately');
  assert.equal(a.get('toast').textContent,messages.en['leaderboard.all_unavailable']);
  assert.equal(a.get('toast').hidden,false);
  assert.equal(a.get('leaderboard-error').hidden,true,'the upgrade prompt is not shown to someone who already updated');
  assert.equal(a.get('leaderboard-empty').hidden,true);
  a.window.receiveLeaderboard({...today,board:{...today.board,period:'today',page:1}});
  assert.equal(a.leaderboardPeriods[2].hidden,true,'a later dated response keeps the tab hidden');
});
test('recovery codes still surface when a dated board arrives on the cumulative tab',()=>{
  const a=app(),sent=[];a.window.ipc.postMessage=message=>sent.push(JSON.parse(message));
  const entries=[
    {rank:1,member_id:'other',nickname:'Mika',role:'other',keyboard:9,mouse:1,total:10},
    {rank:2,member_id:'self',nickname:'Luo',role:'developer',keyboard:4,mouse:2,total:6,is_self:true}
  ];
  const state=(period,extra={})=>({profile:{joined:true,nickname:'Luo',member_id:'self'},board:{period,page:1,total_pages:1,total_entries:2,self_rank:2,starts_on:period==='all'?null:'2026-11-16',ends_on:period==='all'?null:'2026-11-16',self_entry:entries[1],entries,honor_rules:period==='all'?null:[{tier:1,min:0,title:'Keyboard Smoke',tone:'blue',icon:'spark'}],devices:[]},...extra});
  a.window.receiveLeaderboard(state('today'));a.window.receiveLeaderboard(state('today'));
  a.leaderboardPeriods[2].fire();
  a.window.receiveLeaderboard(state('all'));
  assert.equal(a.get('leaderboard-rows').children.length,2);
  assert.notEqual(a.get('leaderboard-recovery-codes').hidden,false,'the codes card starts hidden');
  a.window.receiveLeaderboard(state('today',{recovery_codes:['ABCD-EFGH']}));
  assert.equal(a.get('leaderboard-recovery-codes').hidden,false,'replacing codes must never be swallowed by a period mismatch');
  assert.deepEqual([...a.get('leaderboard-recovery-list').children].map(item=>item.textContent),['ABCD-EFGH']);
  assert.equal(a.get('leaderboard-sync').disabled,false,'the request settles instead of timing out');
  assert.equal(a.get('leaderboard-rows').children.length,2,'the cumulative board survives the dated response');
  assert.equal(a.get('leaderboard-honor-column').hidden,true);
  assert.equal(a.get('leaderboard-range').textContent,messages.en['leaderboard.all_range']);
});

test('downloaded updates await confirmation in every language and never open a browser',()=>{
  for(const platform of ['macos','windows','linux'])for(const locale of Object.keys(messages)){
    const a=app(platform),sent=[];a.window.ipc.postMessage=m=>sent.push(JSON.parse(m));
    a.window.receiveView({locale,language_preference:locale});
    a.window.receiveUpdateState({status:'downloading',version:'0.3.1',can_install:true});
    a.window.receiveUpdateState({status:'ready',version:'0.3.1',can_install:true});
    assert.equal(sent.length,0);
    assert.equal(a.get('check-updates').textContent,messages[locale]['update.install']);
    assert.equal(a.get('check-updates').disabled,false);
    assert.equal(a.get('update-status').textContent,createI18n(messages,locale).t('update.ready',{version:'0.3.1'}));
    assert.equal(a.get('update-install-help').hidden,true);
    a.get('check-updates').fire();assert.deepEqual(sent.pop(),{action:'install_update'});
  }
});
test('WinGet guidance replaces Scoop branding without offering an in-app installer',()=>{
  for(const locale of Object.keys(messages)){
    const a=app('windows'),sent=[];a.window.ipc.postMessage=m=>sent.push(JSON.parse(m));
    a.window.receiveView({locale,language_preference:locale});
    const command='winget upgrade --id endNone.ClickPulse --exact';
    a.window.receiveUpdateState({status:'available',version:'0.3.1',can_install:true,update_command:command});
    assert.ok(a.get('update-managed').textContent.includes('WinGet'));
    assert.ok(a.get('update-managed').textContent.includes(command));
    assert.ok(!a.get('update-managed').textContent.includes('Scoop'));
    a.get('check-updates').fire();assert.deepEqual(sent.pop(),{action:'check_updates'});
  }
});
test('background failure keeps version copy and only explicit error states show failures',()=>{
  for(const locale of Object.keys(messages)){
    const a=app();a.window.receiveView({locale,language_preference:locale});
    a.window.receiveUpdateState({status:'idle',current:'0.2.0'});
    assert.equal(a.get('update-status').textContent,createI18n(messages,locale).t('update.version',{version:'0.2.0'}));
    assert.equal(a.get('update-details').hidden,true);
    assert.equal(a.get('check-updates').disabled,false);
    a.window.receiveUpdateState({status:'error'});
    assert.equal(a.get('update-status').textContent,messages[locale]['update.failed']);
  }
});
test('new-version reminders are localized and never initiate a check, download or install',()=>{
  for(const platform of ['macos','windows'])for(const locale of Object.keys(messages)){
    const a=app(platform),sent=[];let timeout,expire;
    a.context.setTimeout=(fn,ms)=>{timeout=ms;expire=fn;return 1;};a.context.clearTimeout=()=>{};
    a.window.ipc.postMessage=m=>sent.push(JSON.parse(m));
    a.window.receiveView({locale,language_preference:locale});
    a.window.receiveUpdateAvailable('0.2.1');
    assert.equal(a.get('toast').textContent,createI18n(messages,locale).t('update.found',{version:'0.2.1'}));
    assert.equal(a.get('toast').hidden,false);assert.equal(timeout,8000);
    assert.equal(sent.length,0);expire();assert.equal(a.get('toast').hidden,true);
  }
});
test('daily update preference and last attempt survive UI refresh and language changes',()=>{
  for(const platform of ['macos','windows'])for(const locale of Object.keys(messages)){
    const a=app(platform),sent=[];a.window.ipc.postMessage=m=>sent.push(JSON.parse(m));
    a.window.receiveView({locale,auto_check_updates:false,last_update_check:1794310000});
    assert.equal(a.get('automatic-updates').checked,false);
    assert.equal(a.get('update-last-checked').hidden,false);
    assert.ok(a.get('update-last-checked').textContent.startsWith(messages[locale]['update.last_checked'].split('{time}')[0]));
    a.get('automatic-updates').checked=true;a.get('automatic-updates').fire('change');
    assert.deepEqual(sent.pop(),{action:'automatic_updates',enabled:true});
    a.window.receiveView({auto_check_updates:true});a.window.receive(snapshot());
    assert.equal(a.get('automatic-updates').checked,true);assert.equal(sent.length,0);
    a.window.receiveUpdateState({status:'checking'});assert.equal(a.get('automatic-updates').disabled,false);
    a.window.receiveUpdateState({status:'downloading'});assert.equal(a.get('automatic-updates').disabled,false);
    a.get('automatic-updates').checked=false;a.get('automatic-updates').fire('change');
    assert.deepEqual(sent.pop(),{action:'automatic_updates',enabled:false});
    for(const last_update_check of [null,undefined,'invalid',Number.MAX_VALUE]){
      a.window.receiveView({last_update_check});assert.equal(a.get('update-last-checked').hidden,true);
    }
  }
});
test('demo update preview shows the header without enabling installation',()=>{
  const a=app('macos'),sent=[];a.window.ipc.postMessage=m=>sent.push(JSON.parse(m));
  // Plain demo: no simulated version, so the header stays hidden.
  a.window.receiveUpdateState({status:'idle',current:'0.2.0',automatic:false});
  assert.equal(a.get('header-update').hidden,true);
  // Simulated available update (--demo-update-available) renders the top-right control.
  a.window.receiveUpdateState({status:'available',version:'9.9.9-demo',can_install:false,automatic:false});
  assert.equal(a.get('header-update').hidden,false);
  assert.equal(a.get('header-update-text').textContent,messages.en['update.available_short']);
  // No install path: the switch stays off and the header opens release notes only.
  assert.equal(a.get('automatic-updates').disabled,true);
  a.get('header-update').fire();assert.deepEqual(sent.pop(),{action:'update_release'});
});
test('demo, read-only and independent sessions cannot change the installed app daily check',()=>{
  for(const locale of Object.keys(messages)){
    const a=app('macos'),sent=[];a.window.ipc.postMessage=m=>sent.push(JSON.parse(m));
    a.window.receiveView({locale,auto_check_updates:true,last_update_check:1794310000});
    assert.equal(a.get('update-automatic-unavailable').hidden,true);
    a.window.receiveUpdateState({status:'current',current:'0.2.0',automatic:false});
    const toggle=a.get('automatic-updates');
    assert.equal(toggle.checked,false);assert.equal(toggle.disabled,true);
    assert.equal(a.get('update-automatic-unavailable').hidden,false);
    assert.equal(a.get('update-last-checked').hidden,true);
    toggle.checked=true;toggle.fire('change');assert.equal(sent.length,0);
    // Manual checks stay available in these sessions.
    a.get('check-updates').fire();assert.deepEqual(sent.pop(),{action:'check_updates'});
    assert.ok(messages[locale]['update.automatic_unavailable']);
  }
});
test('background downloads leave data controls available until installation starts',()=>{
  const a=app();a.window.receive(snapshot());
  for(const status of ['downloading','verifying','preparing','installing']){
    a.window.receiveUpdateState({status,current:'0.2.0',received:50,total:100});
    assert.equal(a.get('check-updates').disabled,true);
    const installing=['preparing','installing'].includes(status);
    assert.equal(a.get('storage-directory').disabled,installing);assert.equal(a.get('import-history').disabled,installing);
    assert.equal(a.get('reveal').disabled,installing);
    assert.equal(a.get('automatic-updates').disabled,installing);
    assert.equal(a.get('check-updates').attributes['aria-busy'],'true');
  }
  a.window.receiveUpdateState({status:'available',version:'0.2.1',can_install:true});a.window.receiveDataBusy(true);
  assert.equal(a.get('check-updates').disabled,true);
  const sent=[];a.window.ipc.postMessage=m=>sent.push(JSON.parse(m));a.get('check-updates').fire();assert.equal(sent.length,0);
  a.window.receiveDataBusy(false);assert.equal(a.get('check-updates').disabled,false);
});
test('an unavailable installation reports guidance but the update action stays inside the app',()=>{
  const a=app(),sent=[];a.window.ipc.postMessage=m=>sent.push(JSON.parse(m));
  a.window.receiveUpdateState({status:'available',version:'0.2.1',can_install:false});
  assert.equal(a.get('check-updates').textContent,messages.en['update.install']);
  assert.equal(a.get('update-install-help').hidden,false);
  assert.equal(a.get('update-install-help').textContent,messages.en['update.install_help']);
  a.get('check-updates').fire();assert.deepEqual(sent.pop(),{action:'install_update'});
  a.window.receiveUpdateState({status:'error'});a.get('check-updates').fire();assert.deepEqual(sent.pop(),{action:'check_updates'});
  a.window.receiveUpdateState({status:'current'});assert.equal(a.get('update-status').textContent,messages.en['update.current']);
  assert.equal(a.get('update-details').hidden,true);
});
test('all updater states follow all eight languages without restarting a transfer',()=>{
  for(const platform of ['macos','windows'])for(const locale of Object.keys(messages)){
    const a=app(platform),sent=[];a.window.ipc.postMessage=m=>sent.push(JSON.parse(m));
    a.window.receiveUpdateState({status:'downloading',current:'0.2.0',version:'0.2.1',received:51,total:100});
    a.window.receiveView({locale,language_preference:locale});
    assert.equal(a.get('update-status').textContent,createI18n(messages,locale).t('update.downloading',{percent:51}));
    assert.equal(a.get('check-updates').textContent,messages[locale]['update.updating']);
    assert.equal(a.get('check-updates').disabled,true);assert.equal(sent.length,0);
  }
});

test('Linux permission guidance and close decisions remain usable without macOS settings',()=>{
  const a=app('linux'),s=snapshot(),sent=[];
  a.window.ipc.postMessage=body=>sent.push(JSON.parse(body));
  a.window.receive({...s,capture:{listening:false,permission_needed:true,error:'denied',error_code:'error.linux_permission'}});
  a.navigate('settings');
  assert.equal(a.get('capture-settings').hidden,false);
  assert.equal(a.get('permission-reset').hidden,true);
  assert.equal(a.get('permission-reset-settings').hidden,true);
  assert.match(a.get('permission-description').textContent,/usermod -aG input/);
  assert.equal(a.get('error-banner').textContent,messages.en['error.linux_permission']);
  a.get('settings-permission').fire();assert.equal(sent.at(-1).action,'permission');
  a.get('close-overlay').hidden=true;
  a.window.requestClose();assert.equal(a.get('close-overlay').hidden,false);
  a.get('close-quit').fire();assert.deepEqual(sent.at(-1),{action:'close_decision',close_action:'quit',remember:false});
  a.window.receive(s);assert.equal(a.get('permission-banner').hidden,true);
  assert.equal(a.get('permission-description').textContent,messages.en['settings.authorized.linux']);
});
