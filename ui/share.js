'use strict';
const ClickPulseShare=(()=>{
  const SIZES={portrait:{width:1080,height:1350,label:'4:5'},square:{width:1080,height:1080,label:'1:1'},story:{width:1080,height:1920,label:'9:16'}};
  const THEMES={
    blue:{background:'#eef5ff',ink:'#102543',accent:'#2563eb',secondary:'#67c9f4',muted:'#607795',paper:'#ffffff'},
    teal:{background:'#edf8f6',ink:'#102d2e',accent:'#0f8177',secondary:'#64c9bc',muted:'#557a78',paper:'#ffffff'},
    violet:{background:'#f3effc',ink:'#251e3c',accent:'#7c3aed',secondary:'#b49ae8',muted:'#74688a',paper:'#ffffff'},
    graphite:{background:'#eef1f5',ink:'#182330',accent:'#52667e',secondary:'#95aabd',muted:'#687789',paper:'#ffffff'},
    pink:{background:'#fdf0f6',ink:'#2b1522',accent:'#db2777',secondary:'#f9a8d4',muted:'#8d6075',paper:'#ffffff'}
  };
  const QR_PATH='M0 0h7v1h-7zM9 0h3v1h-3zM15 0h2v1h-2zM18 0h3v1h-3zM22 0h7v1h-7zM0 1h1v1h-1zM6 1h1v1h-1zM10 1h1v1h-1zM12 1h1v1h-1zM17 1h1v1h-1zM22 1h1v1h-1zM28 1h1v1h-1zM0 2h1v1h-1zM2 2h3v1h-3zM6 2h1v1h-1zM8 2h1v1h-1zM10 2h1v1h-1zM12 2h1v1h-1zM14 2h1v1h-1zM16 2h1v1h-1zM19 2h2v1h-2zM22 2h1v1h-1zM24 2h3v1h-3zM28 2h1v1h-1zM0 3h1v1h-1zM2 3h3v1h-3zM6 3h1v1h-1zM8 3h2v1h-2zM11 3h1v1h-1zM16 3h2v1h-2zM19 3h1v1h-1zM22 3h1v1h-1zM24 3h3v1h-3zM28 3h1v1h-1zM0 4h1v1h-1zM2 4h3v1h-3zM6 4h1v1h-1zM8 4h2v1h-2zM13 4h3v1h-3zM18 4h3v1h-3zM22 4h1v1h-1zM24 4h3v1h-3zM28 4h1v1h-1zM0 5h1v1h-1zM6 5h1v1h-1zM8 5h1v1h-1zM11 5h6v1h-6zM20 5h1v1h-1zM22 5h1v1h-1zM28 5h1v1h-1zM0 6h7v1h-7zM8 6h1v1h-1zM10 6h1v1h-1zM12 6h1v1h-1zM14 6h1v1h-1zM16 6h1v1h-1zM18 6h1v1h-1zM20 6h1v1h-1zM22 6h7v1h-7zM8 7h2v1h-2zM13 7h1v1h-1zM15 7h1v1h-1zM18 7h1v1h-1zM0 8h1v1h-1zM2 8h5v1h-5zM9 8h1v1h-1zM12 8h1v1h-1zM14 8h2v1h-2zM17 8h1v1h-1zM22 8h5v1h-5zM1 9h1v1h-1zM3 9h1v1h-1zM10 9h2v1h-2zM15 9h2v1h-2zM19 9h6v1h-6zM28 9h1v1h-1zM1 10h1v1h-1zM3 10h4v1h-4zM8 10h4v1h-4zM21 10h3v1h-3zM0 11h3v1h-3zM4 11h1v1h-1zM7 11h5v1h-5zM14 11h1v1h-1zM16 11h1v1h-1zM19 11h2v1h-2zM22 11h1v1h-1zM24 11h2v1h-2zM27 11h1v1h-1zM2 12h3v1h-3zM6 12h1v1h-1zM8 12h3v1h-3zM12 12h1v1h-1zM16 12h2v1h-2zM25 12h2v1h-2zM1 13h2v1h-2zM5 13h1v1h-1zM7 13h4v1h-4zM13 13h3v1h-3zM19 13h2v1h-2zM22 13h3v1h-3zM28 13h1v1h-1zM1 14h1v1h-1zM3 14h2v1h-2zM6 14h1v1h-1zM8 14h1v1h-1zM12 14h5v1h-5zM21 14h1v1h-1zM23 14h4v1h-4zM1 15h5v1h-5zM7 15h1v1h-1zM9 15h2v1h-2zM12 15h2v1h-2zM15 15h1v1h-1zM18 15h4v1h-4zM27 15h1v1h-1zM4 16h1v1h-1zM6 16h2v1h-2zM12 16h1v1h-1zM14 16h2v1h-2zM17 16h1v1h-1zM19 16h1v1h-1zM25 16h2v1h-2zM0 17h1v1h-1zM2 17h1v1h-1zM4 17h1v1h-1zM7 17h4v1h-4zM15 17h2v1h-2zM18 17h2v1h-2zM22 17h3v1h-3zM26 17h1v1h-1zM28 17h1v1h-1zM0 18h1v1h-1zM2 18h1v1h-1zM4 18h1v1h-1zM6 18h1v1h-1zM8 18h1v1h-1zM10 18h2v1h-2zM20 18h1v1h-1zM24 18h1v1h-1zM26 18h1v1h-1zM0 19h1v1h-1zM2 19h2v1h-2zM7 19h6v1h-6zM14 19h1v1h-1zM16 19h1v1h-1zM20 19h1v1h-1zM23 19h1v1h-1zM27 19h1v1h-1zM0 20h1v1h-1zM4 20h5v1h-5zM11 20h2v1h-2zM17 20h1v1h-1zM20 20h5v1h-5zM26 20h3v1h-3zM8 21h1v1h-1zM10 21h1v1h-1zM13 21h3v1h-3zM17 21h1v1h-1zM20 21h1v1h-1zM24 21h5v1h-5zM0 22h7v1h-7zM9 22h3v1h-3zM13 22h3v1h-3zM18 22h3v1h-3zM22 22h1v1h-1zM24 22h3v1h-3zM0 23h1v1h-1zM6 23h1v1h-1zM8 23h1v1h-1zM10 23h4v1h-4zM16 23h1v1h-1zM18 23h3v1h-3zM24 23h1v1h-1zM28 23h1v1h-1zM0 24h1v1h-1zM2 24h3v1h-3zM6 24h1v1h-1zM8 24h2v1h-2zM11 24h1v1h-1zM14 24h1v1h-1zM17 24h2v1h-2zM20 24h5v1h-5zM26 24h1v1h-1zM28 24h1v1h-1zM0 25h1v1h-1zM2 25h3v1h-3zM6 25h1v1h-1zM8 25h6v1h-6zM16 25h5v1h-5zM25 25h2v1h-2zM0 26h1v1h-1zM2 26h3v1h-3zM6 26h1v1h-1zM8 26h2v1h-2zM12 26h1v1h-1zM14 26h4v1h-4zM21 26h7v1h-7zM0 27h1v1h-1zM6 27h1v1h-1zM10 27h1v1h-1zM13 27h2v1h-2zM18 27h3v1h-3zM22 27h2v1h-2zM25 27h1v1h-1zM27 27h1v1h-1zM0 28h7v1h-7zM8 28h1v1h-1zM10 28h1v1h-1zM12 28h1v1h-1zM14 28h2v1h-2zM17 28h1v1h-1zM19 28h1v1h-1zM21 28h1v1h-1zM24 28h1v1h-1zM26 28h1v1h-1z';
  const DEFAULTS={version:1,template:'fingerprint',theme:'blue',ratio:'portrait',show_keyboard:true,show_mouse:true,show_peak:true,show_qr:true,show_brand:true,privacy:false};
  const count=c=>(Number(c?.keyboard)||0)+(Number(c?.mouse)||0);
  function normalizeSettings(value={}){
    const next={...DEFAULTS,...value,version:1};
    if(!Object.prototype.hasOwnProperty.call(THEMES,next.theme))next.theme='blue';
    if(!Object.prototype.hasOwnProperty.call(SIZES,next.ratio))next.ratio='portrait';
    next.template='fingerprint';
    for(const key of ['show_keyboard','show_mouse','show_peak','show_qr','show_brand','privacy'])next[key]=!!next[key];
    return next;
  }
  function dayStamp(value){return Date.parse(value+'T00:00:00Z');}
  function streak(records,selected){
    const active=new Set((records||[]).filter(row=>count(row.counts)>0).map(row=>row.day));
    let cursor=dayStamp(selected),days=0;
    while(active.has(new Date(cursor).toISOString().slice(0,10))){days++;cursor-=86400000;}
    return days;
  }
  function buildPeriod(snapshot,mode,anchorDay){
    const today=String(snapshot?.now||'').slice(0,10),history=snapshot?.history_days||[];
    let startDay,endDay;
    if(mode==='week'){
      const anchor=new Date(anchorDay+'T00:00:00Z');
      const dayOfWeek=anchor.getUTCDay();
      const monday=new Date(anchor.getTime()-(dayOfWeek===0?6:dayOfWeek-1)*86400000);
      startDay=monday.toISOString().slice(0,10);
      endDay=new Date(monday.getTime()+6*86400000).toISOString().slice(0,10);
    }else if(mode==='month'){
      const anchor=new Date(anchorDay+'T00:00:00Z');
      const year=anchor.getUTCFullYear(),month=anchor.getUTCMonth();
      startDay=new Date(Date.UTC(year,month,1)).toISOString().slice(0,10);
      endDay=new Date(Date.UTC(year,month+1,0)).toISOString().slice(0,10);
    }else{
      return build(snapshot,anchorDay);
    }
    const rows=history.some(item=>item.day===today)?history:[...history,{day:today,counts:snapshot?.today||{keyboard:0,mouse:0}}];
    const periodRows=rows.filter(item=>item.day>=startDay&&item.day<=endDay);
    const totalCounts={keyboard:0,mouse:0};
    for(const row of periodRows){
      totalCounts.keyboard+=(Number(row.counts?.keyboard)||0);
      totalCounts.mouse+=(Number(row.counts?.mouse)||0);
    }
    const total=totalCounts.keyboard+totalCounts.mouse;
    const dayCount=periodRows.length;
    const avgDaily=dayCount>0?total/dayCount:0;
    return {day:anchorDay,period:{mode,start:startDay,end:endDay},today,counts:totalCounts,total,signal:[],peak:null,streak:streak(history,anchorDay),live:false,previousTotal:null,weeklyAverage:null,dayCount,avgDaily};
  }
  function build(snapshot,selectedDay){
    const today=String(snapshot?.now||'').slice(0,10),history=snapshot?.history_days||[];
    const row=history.find(item=>item.day===selectedDay);
    const counts=selectedDay===today?snapshot?.today:(row?.counts||{keyboard:0,mouse:0});
    const live=selectedDay===today&&Array.isArray(snapshot?.hourly)&&snapshot.hourly.length;
    const hourly=live?snapshot.hourly.map(item=>({value:count(item.counts),start_ms:item.start_ms,end_ms:item.end_ms})):[];
    const signal=live?hourly.map(item=>item.value):[];
    const peak=hourly.length?hourly.reduce((best,item)=>item.value>best.value?item:best,hourly[0]):null;
    const previous=history.find(item=>item.day===new Date(dayStamp(selectedDay)-86400000).toISOString().slice(0,10));
    const week=history.filter(item=>item.day<=selectedDay&&item.day>=new Date(dayStamp(selectedDay)-6*86400000).toISOString().slice(0,10));
    const previousTotal=previous?count(previous.counts):null;
    return {day:selectedDay,today,counts:{keyboard:Number(counts?.keyboard)||0,mouse:Number(counts?.mouse)||0},total:count(counts),signal,peak,streak:streak(history,selectedDay),live:!!live,previousTotal,weeklyAverage:week.length?week.reduce((sum,item)=>sum+count(item.counts),0)/week.length:null};
  }
  const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[char]));
  function smooth(points){
    if(!points.length)return '';
    let path=`M${points[0][0].toFixed(1)} ${points[0][1].toFixed(1)}`;
    for(let i=1;i<points.length;i++){
      const prev=points[i-1],point=points[i],mx=(prev[0]+point[0])/2;
      path+=` C${mx.toFixed(1)} ${prev[1].toFixed(1)},${mx.toFixed(1)} ${point[1].toFixed(1)},${point[0].toFixed(1)} ${point[1].toFixed(1)}`;
    }
    return path;
  }
  function render(model,rawSettings,copy){
    const settings=normalizeSettings(rawSettings),size=SIZES[settings.ratio],theme=THEMES[settings.theme],width=size.width,height=size.height;
    const story=settings.ratio==='story',square=settings.ratio==='square',pad=story?78:72;
    const footerY=height-(story?250:square?140:210),headerY=pad+44;
    const heroY=story?350:square?245:270,statsY=story?610:square?440:510,chartY=story?900:square?625:745,metricsY=story?1450:square?840:1055;
    const chartH=story?330:square?180:220,chartW=width-pad*2;
    const formatNumber=copy.number||String, totalText=settings.privacy?esc(copy.private_total||'Private activity'):esc(formatNumber(model.total));
    const totalLabel=settings.privacy?esc(copy.private_hint):esc(copy.total_label);
    const keyboard=model.counts.keyboard,mouse=model.counts.mouse,total=Math.max(1,model.total);
    const visible=[];if(settings.show_keyboard)visible.push({label:copy.keyboard,value:settings.privacy?'—':formatNumber(keyboard),ratio:keyboard/total,color:theme.accent});if(settings.show_mouse)visible.push({label:copy.mouse,value:settings.privacy?'—':formatNumber(mouse),ratio:mouse/total,color:theme.secondary});
    const cardGap=18,cardW=(width-pad*2-cardGap)/2,cardH=story?190:140;
    const statMarkup=visible.map((item,index)=>{const x=pad+index*(cardW+cardGap),y=statsY;return `<g><rect x="${x}" y="${y}" width="${cardW}" height="${cardH}" rx="24" fill="${theme.paper}"/><circle cx="${x+42}" cy="${y+42}" r="15" fill="${item.color}" opacity=".18"/><text x="${x+72}" y="${y+48}" class="label">${esc(item.label)}</text><text x="${x+28}" y="${y+96}" class="stat">${esc(item.value)}</text><rect x="${x+28}" y="${y+cardH-24}" width="${cardW-56}" height="9" rx="5" fill="${theme.secondary}" opacity=".3"/><rect x="${x+28}" y="${y+cardH-24}" width="${(cardW-56)*item.ratio}" height="9" rx="5" fill="${item.color}"/></g>`}).join('');
    const chartTop=chartY+45,chartBottom=chartY+chartH-28;
    const signature=model.period?copy.period_signature(copy.number(model.dayCount),copy.number(Math.round(model.avgDaily))):copy.daily_signature;
    const dateLabel=model.period?copy.period_range(model.period.start,model.period.end):copy.date(model.day);
    const chart=model.live&&model.signal.length?(()=>{const max=Math.max(1,...model.signal),pts=model.signal.map((v,i)=>[pad+i*chartW/Math.max(1,model.signal.length-1),chartBottom-v/max*(chartBottom-chartTop)]);const line=smooth(pts),labels=settings.privacy?'':[0,4,8,12,16,20,24].map((h,i)=>`<text x="${pad+i*chartW/6}" y="${chartBottom+30}" text-anchor="middle" class="tiny">${String(h).padStart(2,'0')}:00</text>`).join('');return `<path d="${line} L${width-pad} ${chartBottom} L${pad} ${chartBottom} Z" fill="${theme.secondary}" opacity="${settings.privacy?'.18':'.38'}"/><path d="${line}" fill="none" stroke="${theme.accent}" stroke-width="7" stroke-linecap="round" opacity="${settings.privacy?'.55':'.9'}"/>${labels}`})():`<text x="${width/2}" y="${chartY+100}" text-anchor="middle" class="caption">${esc(signature)}</text>`;
    const metrics=[];if(model.streak)metrics.push([copy.streak,copy.days(model.streak)]);if(model.previousTotal!==null&&!settings.privacy)metrics.push([copy.yesterday,`${model.total>=model.previousTotal?'+':''}${formatNumber(model.total-model.previousTotal)}`]);if(model.weeklyAverage!==null&&!settings.privacy)metrics.push([copy.weekly,formatNumber(Math.round(model.weeklyAverage))]);
    const metricW=(width-pad*2)/Math.max(1,metrics.length),metricMarkup=metrics.map(([label,value],i)=>`<g transform="translate(${pad+i*metricW} ${metricsY})"><text class="label">${esc(label)}</text><text y="54" class="stat">${esc(value)}</text></g>`).join('');
    const qrSize=story?150:128,qrX=width-pad-qrSize,qrY=footerY+(height-footerY-qrSize)/2;
    const qr=settings.show_qr?`<g transform="translate(${qrX} ${qrY})"><rect x="-8" y="-8" width="${qrSize+16}" height="${qrSize+16}" rx="12" fill="white"/><g transform="scale(${qrSize/29})"><path d="${QR_PATH}" fill="${theme.ink}"/></g></g>`:'';
    const brand=settings.show_brand?`<g transform="translate(${pad} ${footerY+45})"><circle cx="24" cy="24" r="24" fill="${theme.accent}"/><path d="M12 25h8l4-14 5 25 5-14h8" fill="none" stroke="white" stroke-width="3" stroke-linecap="round"/><text x="62" y="22" class="brand">ClickPulse Social</text><text x="62" y="52" class="tiny">${esc(copy.local_only)}</text></g>`:'';
    const headerBrand=settings.show_brand?`<g><circle cx="${pad+24}" cy="${headerY-24}" r="24" fill="${theme.accent}"/><path d="M${pad+12} ${headerY-23}h8l4-14 5 25 5-14h8" fill="none" stroke="white" stroke-width="3" stroke-linecap="round"/><text x="${pad+62}" y="${headerY}" class="brand">ClickPulse Social</text></g>`:'';
    const descriptor=model.peak&&settings.show_peak&&!settings.privacy?esc(copy.peak(model.peak.start_ms,model.peak.end_ms)):'';
    const heroSize=square?100:story?112:120;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(copy.aria)}"><defs><linearGradient id="bg" x2="0" y2="1"><stop stop-color="${theme.paper}"/><stop offset="1" stop-color="${theme.background}"/></linearGradient></defs><rect width="${width}" height="${height}" rx="48" fill="url(#bg)"/><style>text{font-family:Inter,'Noto Sans SC','Segoe UI',sans-serif;fill:${theme.ink}}.brand{font-size:30px;font-weight:700}.date{font-size:24px;font-weight:600;fill:${theme.muted}}.hero{font-size:${heroSize}px;font-weight:750;letter-spacing:-4px;font-variant-numeric:tabular-nums}.total-label{font-size:24px;font-weight:560;fill:${theme.muted}}.label{font-size:20px;font-weight:600;fill:${theme.muted}}.stat{font-size:36px;font-weight:700;font-variant-numeric:tabular-nums}.tiny{font-size:17px;fill:${theme.muted}}.caption{font-size:22px;fill:${theme.muted}}</style>${headerBrand}<text x="${width-pad}" y="${headerY}" text-anchor="end" class="date">${esc(dateLabel)}</text><text x="${pad}" y="${heroY}" class="hero">${totalText}</text><text x="${pad}" y="${heroY+42}" class="total-label">${totalLabel}</text>${descriptor?`<text x="${width-pad}" y="${heroY+38}" text-anchor="end" class="caption">${descriptor}</text>`:''}${statMarkup}<text x="${pad}" y="${chartY}" class="brand">${esc(copy.chart_title)}</text>${chart}${metricMarkup}<path d="M0 ${footerY+25} Q${width*.24} ${footerY-22} ${width*.48} ${footerY+24} T${width} ${footerY+15} V${height} H0Z" fill="${theme.secondary}" opacity=".22"/>${brand}${qr}</svg>`;
  }
  function svgBase64(svg){
    const bytes=new TextEncoder().encode(svg);let binary='';
    for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
    return btoa(binary);
  }
  function toPng(svg,ratio){
    const size=SIZES[ratio]||SIZES.portrait;
    return new Promise((resolve,reject)=>{
      const image=new Image();
      image.onload=()=>{
        try{
          const canvas=document.createElement('canvas');
          canvas.width=size.width;
          canvas.height=size.height;
          const context=canvas.getContext('2d');
          if(!context){reject(new Error('Could not create canvas context'));return;}
          context.drawImage(image,0,0,size.width,size.height);
          const dataURL=canvas.toDataURL('image/png');
          if(!dataURL||!dataURL.startsWith('data:image/png')){reject(new Error('Invalid PNG data URL'));return;}
          resolve(dataURL.split(',')[1]);
        }catch(error){
          console.error('Canvas rendering failed:',error);
          reject(new Error(`Canvas error: ${error.message}`));
        }
      };
      image.onerror=(event)=>{
        console.error('Image load failed:',event);
        reject(new Error('SVG image failed to load'));
      };
      try{
        const base64=svgBase64(svg);
        image.src='data:image/svg+xml;base64,'+base64;
      }catch(error){
        console.error('SVG encoding failed:',error);
        reject(new Error(`SVG encoding error: ${error.message}`));
      }
    });
  }
  return {SIZES,THEMES,DEFAULTS,normalizeSettings,build,buildPeriod,render,toPng};
})();
if(typeof module!=='undefined')module.exports=ClickPulseShare;
