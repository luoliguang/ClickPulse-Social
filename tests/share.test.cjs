const test=require('node:test');
const assert=require('node:assert/strict');
const Share=require('../ui/share.js');

const snapshot={
  now:'2026-03-15T16:20:00+08:00',
  today:{keyboard:1200,mouse:340},
  history_days:[
    {day:'2026-03-13',counts:{keyboard:40,mouse:10}},
    {day:'2026-03-14',counts:{keyboard:80,mouse:20}},
    {day:'2026-03-15',counts:{keyboard:1200,mouse:340}},
  ],
  hourly:[
    {start_ms:1,end_ms:2,counts:{keyboard:10,mouse:3}},
    {start_ms:2,end_ms:3,counts:{keyboard:90,mouse:7}},
  ],
};
const copy={number:String,date:String,period_range:(start,end)=>`${start}–${end}`,period_signature:(days,avg)=>`${days} days · avg ${avg}`,keyboard:'Keyboard',mouse:'Mouse',peak:(start,end)=>`Peak ${start}-${end}`,streak:'Streak',days:value=>`${value} days`,scan:'Scan',local_only:'Local',total_label:'inputs',private_total:'Private',private_hint:'Hidden',live_signature:'Live',daily_signature:'Daily',chart_title:'24h activity',yesterday:'vs yesterday',weekly:'Week average',aria:'Card'};

test('build uses measured hourly activity only for today',()=>{
  const today=Share.build(snapshot,'2026-03-15');
  assert.equal(today.total,1540);
  assert.equal(today.live,true);
  assert.equal(today.peak.start_ms,2);
  assert.equal(today.streak,3);
  assert.equal(today.previousTotal,100);
  assert.ok(Math.abs(today.weeklyAverage-1690/3)<1e-9);

  const history=Share.build(snapshot,'2026-03-14');
  assert.deepEqual(history.counts,{keyboard:80,mouse:20});
  assert.equal(history.live,false);
  assert.equal(history.peak,null);
  assert.equal(history.signal.length,0);
  assert.equal(history.previousTotal,50);
  assert.equal(history.weeklyAverage,75);
});

test('buildPeriod aggregates real weekly and monthly rows without hourly data',()=>{
  const week=Share.buildPeriod(snapshot,'week','2026-03-15');
  assert.deepEqual(week.period,{mode:'week',start:'2026-03-09',end:'2026-03-15'});
  assert.deepEqual(week.counts,{keyboard:1320,mouse:370});
  assert.equal(week.total,1690);
  assert.equal(week.dayCount,3);
  assert.ok(Math.abs(week.avgDaily-1690/3)<1e-9);
  assert.equal(week.live,false);
  assert.deepEqual(week.signal,[]);

  const month=Share.buildPeriod(snapshot,'month','2026-03-15');
  assert.deepEqual(month.period,{mode:'month',start:'2026-03-01',end:'2026-03-31'});
  assert.equal(month.total,1690);
  const svg=Share.render(month,{ratio:'portrait'},copy);
  assert.match(svg,/2026-03-01–2026-03-31/);
  assert.match(svg,/3 days · avg 563/);
  assert.doesNotMatch(svg,/00:00/);
});

test('buildPeriod includes today when history has not persisted it yet',()=>{
  const withoutToday={...snapshot,history_days:snapshot.history_days.filter(row=>row.day!=='2026-03-15')};
  const week=Share.buildPeriod(withoutToday,'week','2026-03-15');
  assert.equal(week.total,1690);
  assert.equal(week.dayCount,3);
});

test('settings reject unknown theme and ratio values',()=>{
  const settings=Share.normalizeSettings({version:99,theme:'unknown',ratio:'wide',show_qr:0,privacy:1});
  assert.equal(settings.version,1);
  assert.equal(settings.theme,'blue');
  assert.equal(settings.ratio,'portrait');
  assert.equal(settings.show_qr,false);
  assert.equal(settings.privacy,true);
});

test('one SVG renderer supports ratios, privacy, branding, and QR options',()=>{
  const model=Share.build(snapshot,'2026-03-15');
  const full=Share.render(model,{theme:'pink',ratio:'story'},copy);
  assert.match(full,/width="1080" height="1920"/);
  assert.match(full,/ClickPulse/);
  assert.match(full,/1540/);
  assert.match(full,/M0 0h7v1h-7z/);
  assert.match(full,/00:00/);
  assert.match(full,/24h activity/);

  const privateCard=Share.render(model,{ratio:'square',privacy:true,show_qr:false,show_brand:false},copy);
  assert.match(privateCard,/width="1080" height="1080"/);
  assert.match(privateCard,/Private/);
  assert.doesNotMatch(privateCard,/1540/);
  assert.doesNotMatch(privateCard,/>\+1440</);
  assert.doesNotMatch(privateCard,/>563</);
  assert.doesNotMatch(privateCard,/>vs yesterday<|>Week average</);
  assert.doesNotMatch(privateCard,/M0 0h7v1h-7z/);
  assert.doesNotMatch(privateCard,/>ClickPulse</);
  assert.doesNotMatch(privateCard,/00:00/);
});

test('historical card does not fabricate an hourly chart',()=>{
  const svg=Share.render(Share.build(snapshot,'2026-03-14'),{ratio:'portrait'},copy);
  assert.doesNotMatch(svg,/00:00/);
  assert.match(svg,/Daily/);
});

test('copy is escaped before it enters SVG',()=>{
  const svg=Share.render(Share.build(snapshot,'2026-03-15'),{}, {...copy,total_label:'<unsafe & value>'});
  assert.match(svg,/&lt;unsafe &amp; value&gt;/);
  assert.doesNotMatch(svg,/<unsafe/);
});
