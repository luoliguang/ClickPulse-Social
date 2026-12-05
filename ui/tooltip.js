const hudTooltip=(()=>{
  const tip=$('hud-tooltip');
  if(!tip||typeof tip.querySelector!=='function'||typeof document.addEventListener!=='function')return {hide(){},sync(){}};
  const label=tip.querySelector('.hud-tooltip-label'),body=tip.querySelector('.hud-tooltip-body');
  const target=node=>node?.closest?.('[data-tooltip]');
  let anchor=null,pending=null,timer=0,frame=0,pointer=null,lastText=null;
  function position(){
    frame=0;
    if(!anchor)return;
    const r=anchor.getBoundingClientRect(),width=tip.offsetWidth,height=tip.offsetHeight,margin=8,gap=12;
    const left=pointer?pointer.x+gap:r.left+(r.width-width)/2;
    let x=left,y=(pointer?pointer.y:r.top)-height-gap;
    if(pointer&&x+width>innerWidth-margin)x=pointer.x-width-gap;
    const below=y<margin;
    if(below)y=(pointer?pointer.y:r.bottom)+gap;
    tip.dataset.placement=below?'bottom':'top';tip.dataset.follow=String(!!pointer);
    tip.style.left=Math.round(Math.max(margin,Math.min(x,innerWidth-width-margin)))+'px';
    tip.style.top=Math.round(Math.max(margin,Math.min(y,innerHeight-height-margin)))+'px';
  }
  function cancelPending(){clearTimeout(timer);pending=null;}
  function hide(){
    cancelPending();cancelAnimationFrame(frame);frame=0;
    anchor?.classList.remove('tooltip-active');anchor=null;pointer=null;lastText=null;
    tip.classList.remove('is-visible');tip.setAttribute('aria-hidden','true');
  }
  function show(el){
    cancelPending();
    if(!el?.isConnected||!el.dataset.tooltip){hide();return;}
    if(el!==anchor){anchor?.classList.remove('tooltip-active');el.classList.add('tooltip-active');anchor=el;}
    const text=el.dataset.tooltip;
    if(text!==lastText){
      const split=text.indexOf(' · ');
      label.hidden=split<0;label.textContent=split<0?'':text.slice(0,split);
      body.textContent=split<0?text:text.slice(split+3);lastText=text;
    }
    if(!frame)position();tip.classList.add('is-visible');tip.setAttribute('aria-hidden','false');
  }
  function setPointer(event){pointer={x:event.clientX,y:event.clientY};}
  document.addEventListener('pointerover',event=>{
    if(event.pointerType==='touch')return;
    const el=target(event.target);if(!el)return;
    setPointer(event);if(el===anchor||el===pending)return;
    if(anchor){show(el);return;}
    cancelPending();pending=el;timer=setTimeout(()=>show(el),60);
  },{passive:true});
  document.addEventListener('pointermove',event=>{
    if(event.pointerType==='touch'||(!anchor&&!pending)||!target(event.target))return;
    setPointer(event);if(anchor&&!frame)frame=requestAnimationFrame(position);
  },{passive:true});
  document.addEventListener('pointerout',event=>{
    if(event.pointerType==='touch'||!target(event.target)||target(event.relatedTarget))return;
    const focused=target(document.activeElement);
    if(focused?.matches(':focus-visible')){pointer=null;show(focused);}else hide();
  });
  document.addEventListener('focusin',event=>{
    const el=target(event.target);if(!el){hide();return;}
    if(el.hasAttribute('data-chart-point')){
      const group=el.closest('[data-chart-group]');
      const previous=group?.querySelector('[data-chart-point][tabindex="0"]');if(previous)previous.tabIndex=-1;el.tabIndex=0;
    }
    pointer=null;show(el);
  });
  document.addEventListener('focusout',event=>{if(!target(event.relatedTarget))hide();});
  document.addEventListener('click',event=>{const el=target(event.target);if(!el)hide();else if(!pointer)show(el);});
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape'){hide();return;}
    const el=event.target.closest?.('[data-chart-point]'),group=el?.closest('[data-chart-group]');if(!group)return;
    const vertical=group.dataset.chartGroup==='calendar';
    const step={ArrowLeft:vertical?-7:-1,ArrowRight:vertical?7:1,ArrowUp:vertical?-1:0,ArrowDown:vertical?1:0}[event.key];
    if(!step&&event.key!=='Home'&&event.key!=='End')return;
    const points=Array.from(group.querySelectorAll('[data-chart-point]'));
    const next=event.key==='Home'?0:event.key==='End'?points.length-1:points.indexOf(el)+step;
    event.preventDefault();points[Math.max(0,Math.min(next,points.length-1))].focus();
  });
  window.addEventListener('scroll',hide,{passive:true,capture:true});window.addEventListener('resize',hide);window.addEventListener('blur',hide);
  function sync(){
    if(!anchor)return;
    const el=pointer?target(document.elementFromPoint(pointer.x,pointer.y)):target(document.activeElement);
    if(el)show(el);else hide();
  }
  return {hide,sync};
})();
