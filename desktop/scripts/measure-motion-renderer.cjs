// Invoked only by measure-motion.mjs. Uses the packaged renderer with an isolated fixture.
const {app,BrowserWindow}=require('electron'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),[version,profile,output]=process.argv.slice(2);
assert.match(version,/^\d+\.\d+\.\d+$/);
assert.equal(path.dirname(fs.realpathSync(profile)),fs.realpathSync(path.join(root,'qa-data')));
assert.match(path.basename(profile),/^motion-[\w-]+$/);
assert.equal(path.dirname(output),path.join(root,'qa-evidence'));
const baseline=process.argv.includes('--baseline')||version==='0.41.5';
const preview=process.argv.includes('--preview');
const result={version,preview,platform:process.platform,arch:process.arch,os:require('node:os').release(),electron:process.versions.electron,chromium:process.versions.chrome,fixture:{smallRows:84,largeRows:1201},viewport:[1280,720]};
process.argv.push('--demo','--data-dir',profile);
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
const target=preview?path.join(profile,'build'):path.join(root,'release','win-'+version,'resources/app.asar');
require(path.join(target,'dist-electron','main.cjs'));
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const until=async(fn,message)=>{for(let i=0;i<150;i++){const value=await fn();if(value)return value;await delay(40);}throw Error(message);};
const finish=setTimeout(()=>{result.error='Benchmark timed out';app.quit();},120000);
app.on('will-quit',()=>{clearTimeout(finish);result.remainingWindows=BrowserWindow.getAllWindows().length;fs.writeFileSync(output,JSON.stringify(result,null,2),'utf8');});
app.whenReady().then(async()=>{
 const win=await until(()=>BrowserWindow.getAllWindows().find(w=>!w.webContents.getURL().includes('panel=')),'Main window missing');
 win.setContentSize(...result.viewport);win.webContents.setBackgroundThrottling(false);result.compositing=app.getGPUFeatureStatus().gpu_compositing;
 const run=(fn,arg)=>win.webContents.executeJavaScript('('+fn.toString()+')('+JSON.stringify(arg)+')');
 await until(()=>run(()=>!!document.querySelector('.top-navigation [aria-label="任务"]')),'Navigation not ready');
 assert.ok((await run(async()=>{const d=await window.journal.snapshot();return d.demo&&d.dataPath;})).startsWith(profile));
 await run(()=>document.querySelector('.top-navigation [aria-label="任务"]').click());
 const scope=async name=>{
  await until(()=>run(name=>!!document.querySelector('[data-content-group="'+name+'"] button[aria-pressed]'),name),'No fixture group');
  await run(name=>document.querySelector('[data-content-group="'+name+'"] button[aria-pressed]').click(),name);
  await until(()=>run(name=>!!document.querySelector('[data-outline-id="'+name+'"]')&&document.querySelector('.tree-page-header h1').textContent.includes(name),name),'Scope did not change');
 };
 await scope('qa-small');
 const sample=async kind=>run(async kind=>{
  const frames=[],commitMs=[];
  const toggle=()=>document.querySelector('[data-outline-id="qa-toggle"] button.tree-chevron');
  const tree=document.querySelector('.outline-scroll');
  const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
  const distribution=values=>{
   if(!values.length)return null;
   const a=values.slice().sort((x,y)=>x-y);
   const quantile=q=>+a[Math.max(0,Math.ceil(a.length*q)-1)].toFixed(2);
   return {n:a.length,p50:quantile(.5),p95:quantile(.95),max:quantile(1),over25:a.filter(x=>x>25).length,over50:a.filter(x=>x>50).length};
  };
  let last,maxRows=0;
  for(let i=0;i<175;i++){
   // performance.now() samples actual callback delivery, including main-thread stalls.
   await frame();const t=performance.now();if(i>=15)frames.push(t-last);last=t;
   if(kind==='scroll')tree.scrollTop=(i%100<50?i%50:49-i%50)*65;
   if(i%10===0)maxRows=Math.max(maxRows,tree.querySelectorAll('[data-outline-id]').length);
   if(kind==='toggle'&&i%8===0){
    const button=toggle(),row=button.closest('[data-outline-id]');
    const now=performance.now();
    const observer=new MutationObserver(()=>{observer.disconnect();if(i>=15)commitMs.push(performance.now()-now);});
    observer.observe(row,{attributeFilter:['aria-expanded']});button.click();
   }
  }
  await frame();return {frameMs:distribution(frames),toggleCommitMs:distribution(commitMs),maxMountedRows:maxRows,frameSamples:frames,commitSamples:commitMs};
 },kind);
 const counts=()=>run(async()=>{
  // Instrumentation is intentionally separate from frame samples.
  const scope=document.querySelector('.outline-scroll'),base=Node.prototype.cloneNode,style=window.getComputedStyle,animate=Element.prototype.animate;
  let rowClones=0,treeStyles=0,treeAnimations=0;
  Node.prototype.cloneNode=function(...args){if(this.nodeType===1&&this.matches('[data-outline-id]'))rowClones++;return base.apply(this,args);};
  window.getComputedStyle=function(el,...args){if(scope.contains(el))treeStyles++;return style.call(this,el,...args);};
  Element.prototype.animate=function(...args){if(scope.contains(this))treeAnimations++;return animate.apply(this,args);};
  try{
   for(let i=0;i<12;i++){scope.querySelector('[data-outline-id="qa-toggle"] button.tree-chevron').click();await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);}
   return {toggles:12,rowClones,treeStyles,treeAnimations};
  }finally{Node.prototype.cloneNode=base;window.getComputedStyle=style;Element.prototype.animate=animate;}
 });
 const preference=async motion=>{await run(motion=>window.journalAppearance.set({theme:'light',motion}),motion);await until(()=>run(v=>document.documentElement.dataset.motion===v,motion),'Motion preference missing');};
 await preference('full');await delay(300);
 result.idle=await sample('idle');result.small=await sample('toggle');result.fullCounters=await counts();
 // Geometry and interaction checks are outside the measured frame loops.
 const toastGeometry=()=>run(()=>{
  const toast=document.createElement('div');toast.className='toast';toast.textContent='合成验证：操作已保存';document.body.append(toast);
  try{
   const animation=toast.getAnimations()[0],animations=animation?1:0;
   const errors=[0,.5,1].map(progress=>{
    if(animation){animation.pause();animation.currentTime=Number(animation.effect.getTiming().duration)*progress;}
    const r=toast.getBoundingClientRect();return Number(Math.abs(r.left+r.width/2-innerWidth/2).toFixed(2));
   });
   return {animations,maxCenterError:Math.max(...errors)};
  }finally{toast.remove();}
 });
 result.toastFull=await toastGeometry();
 if(!baseline){assert.equal(result.fullCounters.rowClones,0);assert.ok(result.fullCounters.treeStyles<180);assert.ok(result.toastFull.maxCenterError<=1);assert.ok(result.fullCounters.treeAnimations>0);assert.equal(result.toastFull.animations,1);}
 if(!baseline){
  result.popover=await run(async()=>{
   const trigger=document.querySelector('.filter-controls button[aria-label="视图选项"]'),panel=document.getElementById(trigger.getAttribute('aria-controls'));
   trigger.focus();trigger.click();await new Promise(r=>setTimeout(r,200));const before=panel.getBoundingClientRect();
   trigger.click();await Promise.resolve();
   const closing=panel.getAnimations(),opacity=closing.find(a=>a.transitionProperty==='opacity');
   if(opacity){opacity.pause();opacity.currentTime=Number(opacity.effect.getTiming().duration)/2;}
   const during=panel.getBoundingClientRect(),at=document.elementFromPoint(before.left+5,before.top+5),alpha=Number(getComputedStyle(panel).opacity);
   const exit={fading:alpha>0&&alpha<1,closed:trigger.getAttribute('aria-expanded')==='false'&&!panel.matches(':popover-open'),released:panel.inert&&!panel.contains(at),anchorError:Math.abs(before.top-during.top)+Math.abs(before.left-during.left)};
   trigger.click();await Promise.resolve();const reopened=panel.matches(':popover-open')&&!panel.inert&&trigger.getAttribute('aria-expanded')==='true';
   await new Promise(r=>setTimeout(r,150));const visible=Number(getComputedStyle(panel).opacity)===1;
   trigger.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));await new Promise(r=>setTimeout(r,130));
   return {...exit,reopened,visible,finished:getComputedStyle(panel).display==='none',focus:document.activeElement===trigger};
  });
  for(const k of ['fading','closed','released','reopened','visible','finished','focus'])assert.equal(result.popover[k],true,'Popover '+k);
  assert.ok(result.popover.anchorError<1);
 }
 await preference('reduce');await delay(100);
 result.reducedCounters=await counts();
 assert.equal(result.reducedCounters.treeAnimations,0);
 result.toastReduced=await toastGeometry();assert.equal(result.toastReduced.animations,0);
 if(!baseline){
  assert.equal(result.reducedCounters.rowClones,0);assert.equal(result.reducedCounters.treeStyles,0);
  // Browser media emulation affects only this synthetic window.
  const debug=win.webContents.debugger;debug.attach();
  try{
   await debug.sendCommand('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
   await preference('system');await delay(60);assert.equal(await run(()=>matchMedia('(prefers-reduced-motion: reduce)').matches),true);
   result.systemReduced=await counts();assert.deepEqual(result.systemReduced,result.reducedCounters);assert.equal((await toastGeometry()).animations,0);
  }finally{await debug.sendCommand('Emulation.setEmulatedMedia',{features:[]});debug.detach();}
 }
 await preference('full');await scope('qa-large');
 await until(()=>run(()=>!!document.querySelector('.virtual-outline')),'Virtualization missing');await delay(350);
 result.virtualScroll=await sample('scroll');assert.ok(result.virtualScroll.maxMountedRows<100);
 if(!baseline){
  const runs=process.argv.includes('--draft-stress')?30:2;
  for(let attempt=0;attempt<runs;attempt++){
  result.virtualDraft=await run(async keyboard=>{
   const trace=[],desc=el=>el?[el.tagName,el.getAttribute?.('aria-label'),el.closest?.('[data-outline-id]')?.dataset.outlineId].join('/'):null;
   const describe=()=>({focus:desc(document.activeElement),editor:desc(pane.querySelector('.inline-editor input')),selected:pane.querySelector('.selected')?.dataset.outlineId??null,top:Math.round(pane.scrollTop),mounted:[...pane.querySelectorAll('[data-outline-id]')].slice(0,3).map(e=>e.dataset.outlineId)});
   const focus=e=>{trace.push({e:e.type,from:desc(e.relatedTarget),to:desc(e.target)});};document.addEventListener('focusin',focus,true);document.addEventListener('focusout',focus,true);
   const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms)),pane=document.querySelector('.virtual-outline');pane.scrollTop=0;await wait(150);
   const title=pane.querySelector('[data-outline-id^="qa-long-"] .tree-title>.editable-value');
   let origin=0;
   if(keyboard){
    // Passive selection stays offscreen. A keyboard user tabs into the visible row and presses F2.
    title.click();pane.scrollTop=3600;await wait(160);origin=pane.scrollTop;
    const target=pane.querySelector('[role="treeitem"][tabindex="0"]');target.focus({preventScroll:true});trace.push({e:'beforeF2',row:desc(target),...describe()});
    target.dispatchEvent(new KeyboardEvent('keydown',{key:'F2',code:'F2',bubbles:true}));
   }else{trace.push({e:'beforeClick',title:desc(title),...describe()});title.click();title.dispatchEvent(new MouseEvent('dblclick',{bubbles:true}));}
   await wait(65);
   const input=pane.querySelector('.inline-editor input');
   trace.push({e:'opened',...describe()});if(!input)throw Error('Inline draft did not open: '+JSON.stringify(trace));
   const value='保留未提交的改名';Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));input.setSelectionRange(2,5);
   trace.push({e:'typed',...describe()});pane.scrollTop=18000;await wait(160);trace.push({e:'scrolled',originalConnected:input.isConnected,...describe()});
   const away={same:pane.querySelector('.inline-editor input')===input,focus:document.activeElement===input,text:input.value===value,selection:input.selectionStart===2&&input.selectionEnd===5,rows:pane.querySelectorAll('[data-outline-id]').length,scrolled:pane.scrollTop>15000};
   pane.scrollTop=origin;await wait(140);const returned=pane.querySelector('.inline-editor input')===input&&input.value===value;
   input.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));await wait(60);
   trace.push({e:'exit',originalConnected:input.isConnected,...describe()});document.removeEventListener('focusin',focus,true);document.removeEventListener('focusout',focus,true);return {...away,returned,cancelled:!pane.querySelector('.inline-editor input'),entry:keyboard?'keyboard':'pointer',trace};
  },attempt%2===1);
  result.draftAttempts=attempt+1;assert.ok(result.virtualDraft.rows<100);for(const key of ['same','focus','text','selection','scrolled','returned','cancelled'])assert.equal(result.virtualDraft[key],true,'Virtual editor '+key);
  }
 }
 await run(()=>document.querySelector('.top-navigation [aria-label="今日"]').click());
 await run(()=>window.journal.command({type:'focus.start',payload:{taskId:'qa-start',skipEstimate:true}}).then(()=>true));
 await until(()=>run(()=>!!document.querySelector('.today-timer .big-timer')),'Timer did not start');await delay(400);
 result.tick=await run(async()=>{
  const target=document.querySelector('.today-timer .big-timer'),values=new Set([target.textContent]);let cssStarts=0,waapiStarts=0;const events=[];
  const observer=new MutationObserver(()=>values.add(target.textContent));
  observer.observe(target,{subtree:true,childList:true,characterData:true});
  const css=e=>{cssStarts++;events.push({name:e.animationName,target:e.target?.className,type:e.target?.tagName,value:target.textContent});},original=Element.prototype.animate;
  document.addEventListener('animationstart',css,true);Element.prototype.animate=function(...a){waapiStarts++;return original.apply(this,a);};
  try{await new Promise(r=>setTimeout(r,3250));return {distinctDisplayedSeconds:values.size,cssStarts,waapiStarts,events};}
  finally{observer.disconnect();document.removeEventListener('animationstart',css,true);Element.prototype.animate=original;}
 });
 assert.ok(result.tick.distinctDisplayedSeconds>=3);assert.equal(result.tick.cssStarts+result.tick.waapiStarts,0);
 result.ok=true;
}).catch(e=>{result.error=e.stack;}).finally(()=>app.quit());
