import {useId,useMemo,useRef,useState} from 'react';
import {Calendar20Regular,Play20Filled} from '@fluentui/react-icons';
import {availableToPlan,planActualMs,rhythmOn,shorterRhythm,workPlanFor,workRows} from '../core/work-plan';
import {outlineIndex,type OutlineIndex} from '../core/outline';
import {blockedReason} from '../core/item-state';
import {latestEndedSession,localDate,sessionMsOnDate,shiftDate,type Task,type WorkRhythm} from '../core/types';
import {useHandSession} from './hand-session';
import {useItemActions} from './useItemActions';
import {useDialogAction} from './useDialogAction';
import {Button,Field,Modal,minuteText,useWorkspaceJournal} from './ui';
import {useDisclosureMotion} from './motion';
import './work-plan.css';

export function TodayChoice({task,compact=false}:{task:Task;compact?:boolean}) {
 const {data,run,busy}=useWorkspaceJournal(),today=localDate(data.now);
 return <TodayChoiceButton task={task} today={today} compact={compact} disabled={busy} onChange={selected=>void run({type:'work-day.choose',payload:{id:task.id,selected}}).catch(()=>{})}/>;
}

export function TodayChoiceButton({task,today,compact,disabled,onChange}:{task:Task;today:string;compact?:boolean;disabled:boolean;onChange:(selected:boolean)=>void}) {
 const selected=!!workPlanFor(task,today),label=selected?'取消今天做':'今天做';
 return <button type="button" className={`today-choice ${compact?'compact':''}`} aria-pressed={selected} aria-label={`${label} ${task.title}`} title={label} disabled={disabled} onClick={event=>{event.stopPropagation();onChange(!selected);}}>
  {compact?<Calendar20Regular aria-hidden="true"/>:label}
 </button>;
}

export function NextStep({task}:{task:Task}) {
 const {data}=useWorkspaceJournal();
 const previous=useMemo(()=>!task.nextAction?latestEndedSession(data.state.sessions,s=>s.taskId===task.id):undefined,[data.state.sessions,task.id,task.nextAction]);
 const text=task.nextAction||previous?.summary||task.description;
 if(!text)return null;
 return <small className="work-next-step" title={text}><span>{task.nextAction?'下一步':previous?.summary?'上次进展':'任务说明'}</span> {text}</small>;
}

export function TodayWorkPlan({rows,index}:{rows:ReturnType<typeof workRows>;index:OutlineIndex}) {
 const {data,dialog,run,busy,date}=useWorkspaceJournal();
 const requestItemAction=useItemActions();
 const actuals=useMemo(()=>new Map(rows.map(({task})=>[task.id,planActualMs(data.state,task.id,date,index)])),[rows,data.state,date,index]);
 if(!rows.length)return null;
 return <section className="work-plan-panel" aria-label="今天做">
  <h2>今天做</h2>
  <ul className="work-plan-list">{rows.map(({task,minutes,time})=>{
   const actual=actuals.get(task.id)??0;
   const done=task.status==='done',reason=!done&&blockedReason(index,task.id),active=data.timers.find(timer=>timer.taskId===task.id);
   return <li key={task.id} className={`work-plan-row today-plan-row${done?' is-complete':''}`}>
    <input type="checkbox" checked={done} aria-label={`完成 ${task.title}`} disabled={busy} onChange={()=>void requestItemAction(task.id,done?'reopen':'done').catch(()=>{})}/>
    <div className="work-plan-title"><button type="button" className="task-link" onClick={()=>dialog({type:'detail',id:task.id})}>{task.title}</button><NextStep task={task}/>{reason&&<small>{reason}</small>}</div>
    <small className="work-plan-time">{time&&<time dateTime={time}>{new Date(time).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'})} · </time>}{actual>0?`${minuteText(actual)} / `:''}{minutes} 分钟</small>
    <div className="work-plan-actions" inert={done}><Button subtle disabled={busy||!!reason||!!active&&!active.paused} onClick={()=>void run(active?{type:'focus.resume',payload:{sessionId:active.sessionId}}:{type:'focus.start',payload:{taskId:task.id,skipEstimate:true}}).catch(()=>{})}><Play20Filled/>{active?.paused?'继续':active?'计时中':'开始'}</Button><TodayChoice task={task} compact/></div>
   </li>;
  })}</ul>
 </section>;
}

export function Yesterday({index}:{index:OutlineIndex}) {
 const {data,date,dialog,run,busy}=useWorkspaceJournal(),hand=useHandSession(data.dataPath);
 const yesterday=shiftDate(date,-1),id=useId(),trigger=useRef<HTMLButtonElement>(null),panel=useRef<HTMLDivElement>(null);
 const [open,setOpen]=useState(false);
 const present=useDisclosureMotion(panel,open);
 const toggle=()=>{
  if(open&&panel.current?.contains(document.activeElement))trigger.current?.focus({preventScroll:true});
  setOpen(!open);
 };
 const outcome=useMemo(()=>{
  const planned=workRows(data.state,yesterday,index,'history');
  const work=new Map<string,{id:string;task?:Task;handId?:string;ms:number;planned:boolean;completed:boolean}>();
  for(const row of planned){
   const {task}=row;
   const completed=!!task.completedAt&&localDate(task.completedAt)===yesterday;
   work.set(task.id,{id:task.id,task,ms:planActualMs(data.state,task.id,yesterday,index),planned:true,completed});
  }
  const plannedIds=new Set(work.keys());
  for(const record of data.state.sessions){
   const ms=sessionMsOnDate(record,yesterday);
   if(ms<=0)continue;
   const node=record.taskId?index.nodes.get(record.taskId):undefined;
   let parent=node?.parentId,contained=false;
   while(parent){if(plannedIds.has(parent)){contained=true;break;}parent=index.nodes.get(parent)?.parentId??null;}
   if(contained||record.taskId&&plannedIds.has(record.taskId))continue;
   const id=record.taskId??(record.handEntryId?`hand:${record.handEntryId}`:'unassigned');
   const existing=work.get(id);
   if(existing)existing.ms+=ms;
   else work.set(id,{id,task:node?.record as Task|undefined,handId:record.handEntryId,ms,planned:false,completed:false});
  }
  return [...work.values()];
 },[data.state,yesterday,index]);
 if(!outcome.length)return null;
 const advanced=outcome.filter(item=>item.ms>0||item.completed).length;
 return <section className="yesterday-panel"><button type="button" ref={trigger} onClick={toggle} aria-expanded={open} aria-controls={id}><strong>昨天</strong><span>{advanced>0?`推进 ${advanced} 项`:''}{advanced>0&&advanced<outcome.length?' · ':''}{advanced<outcome.length?`${outcome.length-advanced} 项暂无记录`:''}</span></button>
  <div id={id} ref={panel} className="yesterday-content" inert={!open} hidden={!present}><ul className="work-plan-list">{outcome.map(item=>{
   const label=item.task?.title??hand.list?.entries.find(entry=>entry.id===item.handId)?.text??hand.list?.formerTitles?.find(entry=>entry.id===item.handId)?.text??(item.handId?'手头记录':'未关联事项');
   const available=item.task&&availableToPlan(item.task,index),already=!!item.task&&!!workPlanFor(item.task,date);
   return <li key={item.id} className="work-plan-row"><div>{item.task?<button type="button" className="task-link" onClick={()=>dialog({type:'detail',id:item.task!.id})}>{label}</button>:<strong>{label}</strong>}<small>{item.completed?'已完成':item.ms>0?minuteText(item.ms):'暂无记录'}</small></div>
    {available&&<div className="actions"><Button subtle aria-pressed={already} aria-disabled={busy} onClick={()=>{if(!busy)void run({type:'work-day.choose',payload:{id:item.task!.id,selected:!already}}).catch(()=>{});}}>{already?'取消今天做':'排到今天'}</Button><Button subtle onClick={()=>dialog({type:'manual',taskId:item.task!.id,initialDate:yesterday})}>补记</Button></div>}
   </li>;
  })}</ul></div>
 </section>;
}

export function WorkRhythmEntry({task}:{task:Task}) {
 const {data,dialog}=useWorkspaceJournal(),rule=rhythmOn(task,localDate(data.now));
 return <Button subtle onClick={()=>dialog({type:'work-rhythm',id:task.id})}>{rule?`每周 ${rule.weekdays.length} 次 · 每次 ${rule.minutes} 分钟`:'安排时间'}</Button>;
}

export function WorkRhythmDialog({id}:{id:string}) {
 const {data,run,dialog,notify}=useWorkspaceJournal(),task=data.state.tasks.find(item=>item.id===id);
 const today=localDate(data.now),prior=task?rhythmOn(task,today):null;
 const [weekdays,setWeekdays]=useState(prior?.weekdays??[1,3,5]);
 const [minutes,setMinutes]=useState(String(prior?.minutes??data.state.settings.targetMinutes));
 const [time,setTime]=useState(prior?.time??'');
 const [until,setUntil]=useState(prior?.until??'');
 const {perform,dismiss,saving,error}=useDialogAction();
 const close=()=>dismiss(()=>dialog(null));
 const save=async(rule:WorkRhythm|null)=>{
  if(await perform(()=>run({type:'work-rhythm.set',payload:{id,rule}}))){dialog(null);notify(rule?'已安排以后要做的日子':'已停止后续安排');}
 };
 return <Modal title="安排时间" onClose={close} busy={saving}>
  <form onSubmit={event=>{event.preventDefault();void save({weekdays,minutes:Number(minutes),time:time||null,until:until||null});}}>
   <fieldset disabled={saving} className="dialog-fields">
    <p className="dialog-task-title">{task?.title}</p>
    <div className="work-weekdays" role="group" aria-label="每周哪几天">{[[1,'一'],[2,'二'],[3,'三'],[4,'四'],[5,'五'],[6,'六'],[0,'日']].map(([value,label])=>{
     const day=Number(value),selected=weekdays.includes(day);
     return <Button type="button" primary={selected} key={day} aria-label={`周${label}`} aria-pressed={selected} onClick={()=>setWeekdays(days=>selected?days.filter(d=>d!==day):[...days,day])}>周{label}</Button>;
    })}</div>
    <Field label="每次几分钟"><input aria-label="每次几分钟" required type="number" min="1" max="720" value={minutes} onChange={event=>setMinutes(event.target.value)}/></Field>
    <details open={prior?.time||prior?.until?true:undefined}>
     <summary>固定时刻或结束日期</summary>
     <div className="form-grid"><Field label="固定开始时刻"><input aria-label="固定开始时刻" type="time" value={time} onChange={event=>setTime(event.target.value)}/></Field><Field label="安排到哪一天"><input aria-label="安排到哪一天" type="date" min={today} value={until} onChange={event=>setUntil(event.target.value)}/></Field></div>
    </details>
    {error&&<p role="alert" className="form-error">{error}</p>}
   </fieldset>
   <footer className="modal-actions">{prior&&<Button type="button" subtle disabled={saving} onClick={()=>void save(null)}>停止后续安排</Button>}<Button type="submit" primary disabled={saving||!weekdays.length||!minutes}>保存安排</Button></footer>
  </form>
 </Modal>;
}

export function RhythmSuggestion({task}:{task:Task}){
 const {data,run,busy,notify}=useWorkspaceJournal();
 const date=localDate(data.now);
 const proposal=useMemo(()=>shorterRhythm(data.state,task,date),[data.state,task,date]);
 const tomorrow=shiftDate(date,1),nextRule=rhythmOn(task,tomorrow);
 if(!proposal||!nextRule||nextRule.until&&nextRule.until<tomorrow||proposal.minutes>=nextRule.minutes)return null;
 return <span className="work-rhythm-suggestion">最近每次约 {proposal.observed} 分钟 <Button subtle disabled={busy} onClick={()=>void run({type:'work-rhythm.set',payload:{id:task.id,afterToday:true,rule:{...nextRule,minutes:proposal.minutes}}}).then(({undoReceipt})=>notify('下次按新的时长安排',undefined,undoReceipt?{type:'history.undo',payload:{receipt:undoReceipt}}:undefined)).catch(()=>{})}>下次改为 {proposal.minutes} 分钟</Button></span>;
}
