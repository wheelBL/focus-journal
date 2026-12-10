import {outlineIndex,outlinePath,type OutlineIndex} from '../core/outline';
import {blockedReason} from '../core/item-state';
import {reviewQueue} from '../core/item-reviews';
import {rhythmOn,workRows} from '../core/work-plan';
import {useHandSession} from './hand-session';
import {FocusFinish} from './FocusFinish';
import {TodayChoice,TodayWorkPlan,Yesterday} from './WorkPlan';
import React,{useMemo,useState} from 'react';
import {Clock20Regular} from '@fluentui/react-icons';
import {latestEndedSession,localDate,sessionMsOnDate,type Session} from '../core/types';
import {recurringEvents} from '../core/recurrence';
import {isEvent,isNote,isTask} from '../core/item-kind';
import {todayCandidates} from '../core/today';
import {useJournal,useWorkspaceJournal,Button} from './ui';
import {SemanticCapture} from './SemanticCapture';
import {FocusHint} from './TimerDock';
import {UnassignedTimerCard,UnassignedQueue} from './SessionAssignment';
import {TaskCard} from './TaskCard';
import {DateNav,JournalRow,SessionRow} from './TodayTimeline';
import {TodayProgress} from './TodayProgress';
import {NowDoing} from './NowDoing';
import {timeText} from './ui';
import './today.css';

export function Today(){
 const {data,date,run,dialog,navigate}=useWorkspaceJournal();
 const {state,timers}=data,isToday=date===localDate(data.now);
 const index=useMemo(()=>outlineIndex(state),[state]);
 const model=useMemo(()=>isToday?todayCandidates(state,data.now,index):null,[isToday,state,index,Math.floor(Date.parse(data.now)/60000)]);
 const hand=useHandSession(data.dataPath);
 const [showSuggestions,setSuggestions]=useState(false);
 const rows=useMemo(()=>isToday?workRows(state,date,index,'today'):[],[isToday,state,date,index]);
 const planIds=useMemo(()=>new Set(rows.map(row=>row.task.id)),[rows]);
 const hiddenHandIds=useMemo(()=>{
  const ids=new Set(state.tasks.filter(task=>task.handEntryId&&(planIds.has(task.id)||task.status==='done'||task.status==='handed-off'||task.status==='cancelled'||task.archived||task.deletedAt)).map(task=>task.handEntryId!));
  for(const session of state.sessions)if(session.status!=='ended'&&session.handEntryId)ids.add(session.handEntryId);
  return ids;
 },[state.tasks,state.sessions,planIds]);
 const activeIds=useMemo(()=>new Set(timers.flatMap(timer=>timer.taskId?[timer.taskId]:[])),[timers]);
 const visiblePlan=rows.filter(({task})=>!activeIds.has(task.id));
 const hasHand=hand.list?.entries.some(entry=>!hiddenHandIds.has(entry.id))??false;
 const hasPlan=visiblePlan.some(({task})=>task.status!=='done'&&
  !(task.plannedDate&&task.plannedDate>date)&&!task.dependencyPlan?.predecessors.some(edge=>state.tasks.find(t=>t.id===edge.id)?.status!=='done'));
 const suggestions=useMemo(()=>{
  if(!model||timers.length||hasPlan||hasHand&&!showSuggestions||!hand.list&& !hand.readFailed)return [];
  const candidates=model.available.filter(task=>task.id!=='inbox'&&!planIds.has(task.id)&&!rhythmOn(task,date)&&!task.workDays?.some(choice=>choice.date===date&&choice.minutes===null));
  const started=candidates.filter(task=>task.startedAt);
  if(started.length)return started.slice(0,showSuggestions?2:1);
  const next=model.next&&candidates.find(task=>task.id===model.next!.id);
  return next?[next]:candidates.slice(0,1);
 },[model,timers.length,hasPlan,hasHand,showSuggestions,hand.list,hand.readFailed,planIds,date]);
 const history=useMemo(()=>{const state=data.state;return [...[...state.notes,...[...state.tasks.filter(t=>isNote(t)&&!t.deletedAt&&!t.archived),...recurringEvents(state.tasks,date,date)].map(t=>({id:t.id,kind:isEvent(t)?'event' as const:'note' as const,text:t.title,taskId:t.id,createdAt:isEvent(t)?t.eventAt!.length===10?`${t.eventAt}T00:00:00`:t.eventAt!:t.createdAt}))].filter(n=>localDate(n.createdAt)===date).map(n=>({id:n.id,at:n.createdAt,note:n,session:null as Session|null})),...state.sessions.filter(s=>s.status==='ended'&&sessionMsOnDate(s,date)>0).map(s=>({id:s.id,at:s.start??`${s.date}T23:59:00`,note:null,session:s}))].sort((a,b)=>Date.parse(a.at)-Date.parse(b.at));},[data.state,date]);
 const dueReviews=useMemo(()=>isToday?reviewQueue(state,date):[],[state,isToday,date]);
 return <section className="page today-page execution-home">
  <header className="page-header"><div><DateNav/><h1>{isToday?'今天，推进什么？':'这一天的进展'}</h1></div><div className="header-actions">{state.deletedSessions.length>0&&<Button subtle onClick={()=>dialog({type:'deleted-effort'})}>已删除投入 ({state.deletedSessions.length})</Button>}<Button onClick={()=>dialog({type:'manual'})}><Clock20Regular/>补记时间</Button></div></header>
  {isToday&&<>
   {model&&<>
    <div className={`today-execution${timers.length?' today-working':''}`}>
     {timers.length>0&&<section className="today-now" aria-label="当前执行"><div className="today-section-heading"><h2>{timers.every(timer=>timer.paused)?'已暂停的计时':'当前计时'}</h2></div><LiveTimers index={model.index}/><FocusHint count={timers.filter(timer=>!timer.paused).length}/></section>}
     <FocusFinish/>
     <TodayWorkPlan rows={visiblePlan} index={model.index}/>
     <NowDoing key={data.dataPath} dataPath={data.dataPath} hiddenIds={hiddenHandIds}/>
     {!timers.length&&!hasPlan&&hasHand&&<Button subtle aria-expanded={showSuggestions} onClick={()=>setSuggestions(open=>!open)}>{showSuggestions?'收起其他任务':'看看其他可继续的任务'}</Button>}
     {suggestions.length>0&&<section className="today-now today-next" aria-label="当前执行"><div className="today-section-heading"><h2>建议继续</h2></div>{suggestions.map(task=><TaskCard key={task.id} task={task} index={model.index} previousSession={latestEndedSession(state.sessions,session=>session.taskId===task.id&&session.durationMs>0)}/>)}</section>}
     {!timers.length&&!visiblePlan.length&&!hasHand&&!suggestions.length&&hand.list&&<div className="actions"><Button primary onClick={()=>void run({type:'focus.start-unassigned'}).catch(()=>{})}>先计时</Button><Button subtle onClick={()=>navigate('projects')}>去任务列表</Button></div>}
    </div>
    <Yesterday index={model.index}/>
    <TodayCapture index={model.index}/>
   </>}
   <div className="today-planning-tools">
    <Button subtle data-operation-entry="today.ai-priorities" onClick={()=>dialog({type:'ai',purpose:'priorities'})}>AI 帮我理清优先级</Button>
   {dueReviews.length>0&&<div className="today-review-entry" aria-label="待回顾事项"><span>{dueReviews.length} 项需要重新判断</span><Button subtle aria-label="打开需要重新判断的事项" onClick={()=>{try{window.sessionStorage.setItem('review-tab','items');window.sessionStorage.setItem('review-queue-request','due');}catch{}navigate('review');}}>打开事项审视 →</Button></div>}
   </div>
  </>}
  <TodayProgress date={date}/>
  <UnassignedQueue/>
  <section className="today-history" aria-label="今日时间线"><div className="today-section-heading"><h2>{isToday?'今日时间线':'当日时间线'}</h2><span className="muted">按发生时间回看 · {history.length} 条记录</span></div><div className="journal">
   {history.map(item=><JournalRow key={item.id} time={item.note?.kind==='event'&&state.tasks.find(t=>t.id===item.id)?.eventAt?.length===10?'全天':item.session&&!item.session.start?'补记':timeText(item.at)}>{item.note?<div className={`note-entry ${item.note.kind==='migration'?'migration':''}`}><strong>{item.note.kind==='event'?'事件':item.note.kind==='migration'?'迁移':'笔记'}</strong>{item.note.taskId?<button className="task-link" onClick={()=>dialog({type:'detail',id:item.note!.taskId!})}>{item.note.text}</button>:<span>{item.note.text}</span>}</div>:<SessionRow session={item.session!}/>}</JournalRow>)}
   {!history.length&&<p className="muted">还没有时间线记录。结束计时后会自动出现在这里，也可以补记投入。</p>}
  </div></section>
 </section>;
}

// Only running clock faces need the per-second overlay. The journal and capture retain their DOM.
function LiveTimers({index}:{index:OutlineIndex}){
 const {data}=useJournal();
 const hand=useHandSession(data.dataPath);
 const titles=useMemo(()=>new Map([...(hand.list?.formerTitles??[]),...(hand.list?.entries??[])].map(entry=>[entry.id,entry.text])),[hand.list]);
 const handIds=useMemo(()=>new Map(data.state.sessions.filter(item=>item.handEntryId).map(item=>[item.id,item.handEntryId!])),[data.state.sessions]);
 const ordered=[...data.timers].sort((a,b)=>Number(a.paused)-Number(b.paused));
 return <>{ordered.map(timer=>{const task=timer.taskId?index.nodes.get(timer.taskId)?.record:null;return <div className="today-timer" key={timer.sessionId}>{task&&'status' in task?<TaskCard task={task} index={index}/>:<UnassignedTimerCard timer={timer} title={titles.get(handIds.get(timer.sessionId)??'')}/>}</div>;})}</>;
}

function TodayCapture({index}:{index:OutlineIndex}){
 const {data,run,dialog,busy}=useWorkspaceJournal();
 const [savedId,setSavedId]=useState<string>();
 const saved=savedId?data.state.tasks.find(task=>task.id===savedId):undefined;
 const timer=data.timers.find(t=>t.taskId===savedId);
 const available=saved&&isTask(saved)&&!blockedReason(index,saved.id);
 const parent=saved?.parentId?outlinePath(index,saved.parentId).map(node=>node.title).join(' / '):'不分组';
 const start=()=>{
  if(!saved||timer||busy||!available)return;
  if(data.timers.some(t=>!t.paused))dialog({type:'start',id:saved.id});
  else void run({type:'focus.start',payload:{taskId:saved.id,skipEstimate:true}}).catch(()=>{});
 };
 return <div className="today-capture">
  <SemanticCapture data={data} run={run} storageKey={`journal.today-capture.${data.dataPath}`} showDefaultDestination={!saved} onSaved={result=>setSavedId(result.commandResult?.createdItemIds[0])}/>
  {saved&&!saved.deletedAt&&<div className="capture-receipt">
   <p role="status">「{saved.title}」已保存到{parent}{isEvent(saved)&&' · 可在日历查看'}</p>
   {available&&<div className="actions"><Button disabled={busy||!!timer} onClick={start}>{timer?(timer.paused?'已暂停':'正在计时'):'开始这项任务'}</Button><TodayChoice task={saved}/></div>}
  </div>}
 </div>;
}
