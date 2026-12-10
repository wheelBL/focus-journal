import {isTask} from './item-kind';
import {blockedReason} from './item-state';
import {deadlineTime} from './deadlines';
import {branchIds,outlineIndex,type OutlineIndex} from './outline';
import {day,number,required} from './validation';
import {localDate,sessionMsOnDate,shiftDate,type JournalState,type Task,type WorkRhythm} from './types';

export function availableToPlan(task:Task,index:OutlineIndex) {
 return task.id!=='inbox'&&isTask(task)&&!task.ownership&&!blockedReason(index,task.id);
}

export function rhythmOn(task:Task,date:string) {
 return task.workRhythm?.findLast(change=>change.from<=date)?.rule??null;
}

export function workRule(raw:unknown,date:string):WorkRhythm|null {
 if(raw===null)return null;
 const value=raw as Partial<WorkRhythm>|null;
 if(!value||!Array.isArray(value.weekdays)||!value.weekdays.length||value.weekdays.some(n=>!Number.isInteger(n)||n<0||n>6))throw Error('请选择每周要做的日子。');
 const minutes=number(value.minutes,1,720);
 if(!Number.isInteger(minutes))throw Error('请填写整分钟。');
 const time=value.time===null?null:required(value.time,5);
 if(time&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))throw Error('请选择有效的开始时刻。');
 const until=value.until===null?null:day(value.until);
 if(until&&until<date)throw Error('结束日期不能早于今天。');
 return {weekdays:[...new Set(value.weekdays)].sort(),minutes,time,until};
}

export function workPlanFor(task:Task,date:string) {
 const rule=rhythmOn(task,date);
 const choice=task.workDays?.find(entry=>entry.date===date);
 if(choice?.minutes===null)return null;
 const scheduled=rule&&(!rule.until||date<=rule.until)&&rule.weekdays.includes(new Date(date+'T12:00').getDay());
 let time:string|null=null;
 if(scheduled&&rule.time){
  const start=new Date(date+'T'+rule.time);
  if(start.getHours()===Number(rule.time.slice(0,2))&&start.getMinutes()===Number(rule.time.slice(3)))time=start.toISOString();
 }
 const cutoff=task.workDeadlines?task.workDeadlines.findLast(change=>change.from<=date)?.at:task.dueAt;
 const due=cutoff?deadlineTime(cutoff):Infinity;
 const usableSlot=scheduled&&Date.parse(time??date+'T00:00')<due;
 if(choice)return {minutes:choice.minutes!,time:usableSlot?time:null,manual:true};
 return usableSlot?{minutes:rule.minutes,time,manual:false}:null;
}

export function chooseWorkDay(task:Task,date:string,selected:boolean,minutes:number) {
 const original=task.workDays??[];
 const existing=workPlanFor(task,date);
 if(!!existing===selected)return;
 if(!selected&&!existing)return;
 const remaining=original.filter(entry=>entry.date!==date);
 const automatic=workPlanFor({...task,workDays:remaining},date);
 task.workDays=selected
  ?automatic?remaining:[...remaining,{date,minutes}]
  :automatic?[...remaining,{date,minutes:null}]:remaining;
}

export function workRows(state:JournalState,date:string,index=outlineIndex(state),mode:'upcoming'|'today'|'history'='upcoming') {
 const result=[];
 for(const task of state.tasks){
  const plan=workPlanFor(task,date);
  if(!plan)continue;
  const finishedToday=mode==='today'&&task.status==='done'&&!!task.completedAt&&localDate(task.completedAt)===date&&!task.deletedAt&&!task.archived;
  if(mode==='history'){
   if(task.createdAt&&localDate(task.createdAt)>date||task.status==='done'&&task.completedAt&&localDate(task.completedAt)<date)continue;
   if(task.deletedAt&&localDate(task.deletedAt)<date||task.status==='handed-off'&&task.ownership?.at&&localDate(task.ownership.at)<date)continue;
  }else if(!finishedToday&&!availableToPlan(task,index))continue;
  result.push({task,...plan});
 }
 return result.sort((a,b)=>(a.time??'~').localeCompare(b.time??'~')||Number(b.manual)-Number(a.manual));
}

/** Time from a descendant advances each enclosing plan once, including overlapping timers. */
export function planActualMs(state:JournalState,taskId:string,date:string,index=outlineIndex(state)) {
 const branch=branchIds(index,taskId);
 const from=Date.parse(date+'T00:00'),to=Date.parse(shiftDate(date,1)+'T00:00');
 let untimed=0;
 const edges:{time:number;rate:number;start:boolean}[]=[];
 for(const session of state.sessions){
  if(!session.taskId||!branch.has(session.taskId))continue;
  if(!session.segments.length){untimed+=sessionMsOnDate(session,date);continue;}
  for(const segment of session.segments){
   const a=Date.parse(segment.start),b=Date.parse(segment.end);
   const start=Math.max(from,a),end=Math.min(to,b);
   if(end>start&&segment.durationMs>0){
    const rate=segment.durationMs/(b-a);
    edges.push({time:start,rate,start:true},{time:end,rate,start:false});
   }
   else if(b<=a&&localDate(a)===date)untimed+=segment.durationMs;
  }
 }
 let previous=from,covered=0,rate=0;
 const active=new Map<number,number>();
 for(const edge of edges.sort((a,b)=>a.time-b.time)){
  covered+=(edge.time-previous)*rate;previous=edge.time;
  const count=(active.get(edge.rate)??0)+(edge.start?1:-1);
  if(count>0)active.set(edge.rate,count);else active.delete(edge.rate);
  if(edge.start)rate=Math.max(rate,edge.rate);
  else if(edge.rate===rate&&!active.has(rate)){
   rate=0;
   for(const remaining of active.keys())rate=Math.max(rate,remaining);
  }
 }
 return covered+untimed;
}

export function shorterRhythm(state:JournalState,task:Task,date:string,index=outlineIndex(state)) {
 const rule=rhythmOn(task,date);
 if(!rule||rule.minutes<=15||!availableToPlan(task,index))return null;
 const samples:number[]=[];
 for(let pass=0;pass<21&&samples.length<3;pass++){
  const on=shiftDate(date,-pass),plan=workPlanFor(task,on);
  if(!plan||plan.manual||plan.minutes!==rule.minutes)continue;
  const actual=planActualMs(state,task.id,on,index)/60000;
  if(actual>=5)samples.push(actual);
 }
 if(samples.length<3||samples.some(minutes=>minutes>rule.minutes*.75))return null;
 const median=samples.sort((a,b)=>a-b)[1];
 return {observed:Math.round(median),minutes:Math.ceil(median/5)*5+5,rule};
}
