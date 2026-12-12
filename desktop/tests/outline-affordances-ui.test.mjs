import {test} from 'node:test';
import assert from 'node:assert/strict';
import {appDom} from './app-dom.mjs';
import {motionDurationMs} from '../src/motion.ts';

test('packaged CSS seconds and development milliseconds drive identical Web Animations',()=>{
 for(const [css,ms] of [['90ms',90],['.09s',90],['0.145s',145],['  .185s ',185],['185ms',185],['1s',1000],['0s',0],['-2ms',0],['invalid',0]]){
  assert.equal(motionDurationMs(css),ms);
 }
});

const row=(h,id)=>h.query('[data-outline-id="'+id+'"]');
const draft=h=>h.query('.inline-creator');
async function configure(h,chord){
 await h.action(()=>{
  window.localStorage.setItem('journal.shortcuts.v1',JSON.stringify({'create-child':chord}));
  window.dispatchEvent(new Event('journal:shortcuts-changed'));
 });
}

test('insert child keeps the real tree slots, destination and draft after level changes',async()=>{
 const h=await appDom();
 try{
  const parent=h.add('准备发布'),child=h.add('第一条',parent);
  await h.mount();await h.click(h.label('任务'));
  const control=h.label('新增子事项 准备发布');
  assert.equal(control.getAttribute('aria-keyshortcuts'),'Control+Insert');
  assert.match(control.title,/Ctrl.*Insert/);
  await h.click(control);
  const field=()=>h.label('新事项名称');
  assert.ok(document.activeElement===field());
  assert.equal(draft(h).dataset.parentId,parent);
  assert.equal(draft(h).dataset.draftLevel,row(h,child).getAttribute('aria-level'));
  assert.equal(h.query('.draft-line').style.paddingLeft,h.query('.tree-name',row(h,child)).style.paddingLeft);
  assert.ok(h.query('.marker-task'));
  assert.ok(!draft(h).textContent.includes('下新增'));
  assert.ok(!draft(h).querySelector('button[type=submit],.draft-path'));
  assert.ok(document.getElementById(field().getAttribute('aria-describedby')).textContent.includes('准备发布'));
  await h.input(field(),'新建同级');
  await h.key(field(),'Tab',{shiftKey:true});
  assert.equal(draft(h).dataset.parentId,h.get(parent).parentId);
  await h.key(field(),'Tab');
  assert.equal(draft(h).dataset.parentId,parent);
  assert.equal(field().value,'新建同级');
  assert.ok(document.activeElement===field());
  await h.key(field(),'Enter',{ctrlKey:true});
  const saved=h.service.snapshot().state.tasks.at(-1);
  assert.equal(saved.parentId,parent);
  assert.equal(saved.title,'新建同级');
  assert.ok(!document.querySelector('.inline-creator'));
 }finally{await h.close();}
});

test('row command advertises the live shortcut and still works when unbound',async()=>{
 const h=await appDom();
 try{
  const id=h.add('当日计划');
  await h.mount();await h.click(h.label('任务'));
  const plus=()=>h.query('.add-child',row(h,id));
  await configure(h,'Primary+Shift+J');
  assert.equal(plus().getAttribute('aria-keyshortcuts'),'Control+Shift+J');
  assert.match(plus().title,/Ctrl.*Shift.*J/);
  await h.key(row(h,id),'Insert',{ctrlKey:true});
  assert.ok(!document.querySelector('.inline-creator'));
  await h.key(row(h,id),'j',{ctrlKey:true,shiftKey:true});
  assert.equal(draft(h).dataset.parentId,id);
  await h.key(h.label('新事项名称'),'Escape');
  await configure(h,null);
  assert.equal(plus().getAttribute('aria-keyshortcuts'),null);
  assert.equal(plus().title,'新增子事项');
  await h.click(plus());
  assert.equal(draft(h).dataset.parentId,id);
  await h.input(h.label('新事项名称'),'- 复习资料');
  assert.ok(h.query('.draft-marker.marker-note'));
  await h.click(h.button('取消',draft(h)));
  assert.ok(!document.querySelector('.inline-creator'));
 }finally{await h.close();}
});

test('Today uses the same title controls and timer controls for free and planned work',async()=>{
 const h=await appDom();
 try{
  const task=h.add('阅读笔记');
  h.service.execute({type:'work-day.choose',payload:{id:task,selected:true}});
  await h.mount();
  assert.ok(h.query('.title-command.quick-capture-global'));
  assert.ok(h.query('.journal-date input[type="date"]'));
  const controls=()=>[...h.query('.today-timer .focus-actions').querySelectorAll('button')].map(b=>b.textContent.trim());
  await h.click(h.query('.title-command.quick-timer-start'));
  const free=controls();
  assert.ok(free.includes('暂停')&&free.includes('结束本次'));
  await h.click(h.button('暂停',h.query('.today-timer .focus-actions')));
  assert.ok(controls().includes('恢复专注'));
  await h.click(h.button('恢复专注',h.query('.today-timer .focus-actions')));
  await h.click(h.button('结束本次',h.query('.today-timer .focus-actions')));
  await h.click(h.query('.today-plan-row .action-start'));
  assert.deepEqual(controls().slice(0,free.length),free);
 }finally{await h.close();}
});
