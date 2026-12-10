import {useCalendarActions} from './CalendarActions';
import {CalendarTimeEntry,type CalendarEntryPresentation} from './CalendarEntry';
import {CalendarShortRecords} from './CalendarShortRecords';
import {defaultCalendarInstants} from './calendar-selection';
import {calendarEntryKey,calendarTimeSpan} from './calendar-time';
import {calendarDayAxis,regularCalendarTicks} from './calendar-axis';
import {sessionTitle} from '../core/session-label';
import React,{useState,useRef,useEffect,useMemo,useCallback,useContext} from 'react';
import {ClockContext} from './JournalClock';
import {WorkspaceContext} from './WorkspaceContext';
import {Add20Regular,Clock20Regular,ChevronLeft20Regular,ChevronRight20Regular,CalendarDay20Regular,CalendarWeekStart20Regular,CalendarMonth20Regular} from '@fluentui/react-icons';
import {useWorkspaceJournal,Button,minuteText,dateLabel} from './ui';
import {localDate,shiftDate,type Session} from '../core/types';
import {reminderTime} from '../core/item-reminders';
import {calendarRange,calendarSessionDays,partition,type CalendarEntry} from './calendar-layout';
import {CalendarDayColumn} from './CalendarDayColumn';
import {readLocal,writeLocal} from './workspace-state';
import {useCalendarViewport} from './useCalendarViewport';
import './calendar-interactions.css';
import {calendarItemColors,calendarColorStyle,type CalendarColorBook} from './calendar-colors';
import './calendar-colors.css';
import './calendar-guide.css';

type Layer='effort'|'reminder'|'event';
const noSessions:Session[]=[];
export function Calendar(){
 const {data,date,setDate,dialog}=useWorkspaceJournal(),clock=useContext(ClockContext);
 const colorStorageKey=`journal.calendar.colors.${data.dataPath}`;
 const [colorBook,setColorBook]=useState(()=>readLocal<CalendarColorBook>(colorStorageKey,{}));
 const colors=useMemo(()=>calendarItemColors(data.state,colorBook),[data.revision,colorBook,data.dataPath]);
 useEffect(()=>{if(colors.changed){writeLocal(colorStorageKey,colors.book);setColorBook(colors.book);}},[colors,colorStorageKey]);
 const colorStyle=useCallback((id:string|null)=>calendarColorStyle(colors.color(id)),[colors]);
 const [mode,setMode]=useState<'day'|'week'|'month'>(()=>{const m=readLocal<string>('journal.calendar.mode','week');return m==='day'||m==='month'?m:'week';});
 const [hourHeight,setHourHeight]=useState(()=>{const value=readLocal('journal.calendar.scale',48);return [48,72,96].includes(value)?value:48;});
 const [layers,setLayers]=useState<Record<Layer,boolean>>(()=>{const saved=readLocal<Partial<Record<Layer,boolean>>>('journal.calendar.layers',{});return {effort:saved?.effort!==false,reminder:saved?.reminder!==false,event:saved?.event!==false};});
 const {entries:actions,openTrash,overlays}=useCalendarActions(),scrollRef=useRef<HTMLDivElement>(null);
 const titles=useMemo(()=>new Map(data.state.tasks.map(task=>[task.id,task.title])),[data.state.tasks]);
 const presentation=useMemo<CalendarEntryPresentation>(()=>({
  actions,colorStyle,openItem:id=>dialog({type:'detail',id}),openPlan:id=>dialog({type:'work-rhythm',id}),
  titleFor:entry=>entry.kind==='effort'?(entry.session.taskId===null?'未关联事项':titles.get(entry.session.taskId)??'事项'):entry.task.title
 }),[actions,colorStyle,dialog,titles]);
 const dates=useMemo(()=>{const weekday=(new Date(`${date}T12:00:00`).getDay()+6)%7,weekStart=shiftDate(date,-weekday);return mode==='day'?[date]:Array.from({length:7},(_,i)=>shiftDate(weekStart,i));},[date,mode]);
 const axes=useMemo(()=>new Map(dates.map(d=>[d,calendarDayAxis(d)])),[dates]);
 const monthDates=useMemo(()=>{const start=date.slice(0,8)+'01',weekday=(new Date(`${start}T12:00:00`).getDay()+6)%7;return Array.from({length:42},(_,i)=>shiftDate(start,i-weekday));},[date]);
 const rangeDates=mode==='month'?monthDates:dates;
 const today=localDate(data.now);
 const periodIncludesToday=mode==='day'?date===today:mode==='week'?dates.includes(today):date.slice(0,7)===today.slice(0,7);
 const effortDay=date<=today?date:periodIncludesToday?today:null;
 // History, recurrence and completion counts stay stable between journal revisions.
 // Only active sessions are overlaid each second, so a ticking timer does not reparse years of history.
 const historical=useMemo(()=>calendarRange({...data.state,sessions:data.state.sessions.filter(s=>s.status==='ended')},rangeDates,[...(Object.keys(layers) as Layer[]).filter(k=>layers[k]),'plan'],mode!=='month',today),[data.state,rangeDates,layers,mode,today]);
 const initialActive=useMemo(()=>data.state.sessions.filter(s=>s.status!=='ended'),[data.state.sessions]);
 const activeSessions=clock?(clock.sessions.length?clock.sessions:noSessions):initialActive;
 const active=useMemo(()=>calendarSessionDays(activeSessions,rangeDates,mode!=='month'&&layers.effort),[activeSessions,rangeDates,mode,layers.effort]);
 const days=useMemo(()=>new Map(rangeDates.map(day=>{
  const past=historical.get(day)!,live=active.get(day)!;
  if(!live.totalMs&&!live.unknown.length&&!live.entries.length)return [day,past] as const;
  let entries=past.entries;
  if(mode!=='month'&&live.entries.length){
   // A live span only changes lanes near itself. Preserve the identity of unaffected historical rows.
   const sources=new Map<CalendarEntry,CalendarEntry>();
   const copies=[...past.entries,...live.entries].map(original=>{const copy={...original};sources.set(copy,original);return copy;});
   entries=partition(copies).map(copy=>{const original=sources.get(copy)!;return original.lanes===copy.lanes&&original.lane===copy.lane?original:copy;});
  }
  return [day,{...past,totalMs:past.totalMs+live.totalMs,unknown:[...past.unknown,...live.unknown],entries}] as const;
 })),[historical,active,rangeDates,mode]);
 const nowHour=(timestamp:string)=>{const t=new Date(timestamp),axis=axes.get(localDate(t))??calendarDayAxis(localDate(t));return axis.special?(t.getTime()-axis.start)/60000/axis.length*24:t.getHours()+t.getMinutes()/60;};
 const defaultHour=useMemo(()=>{
  const today=localDate(data.now);
  if(dates.includes(today))return Math.max(0,nowHour(data.now)-1);
  for(const day of dates){const first=days.get(day)?.entries.find(entry=>entry.kind==='effort');if(first)return Math.max(0,first.top/48-0.5);}
  for(const day of dates){const first=days.get(day)?.entries[0];if(first)return Math.max(0,first.top/48-0.5);}
  return 7;
 },[dates,days,data.now]);
 const viewport=useCalendarViewport(scrollRef,mode,hourHeight,dates[0],defaultHour);
 const unknown=layers.effort?dates.flatMap(day=>days.get(day)?.unknown??[]):[];
 const events=rangeDates.flatMap(day=>days.get(day)!.events);
 useEffect(()=>writeLocal('journal.calendar.mode',mode),[mode]);
 useEffect(()=>writeLocal('journal.calendar.scale',hourHeight),[hourHeight]);
 useEffect(()=>writeLocal('journal.calendar.layers',layers),[layers]);
 const add=(day=date,start?:string)=>{const span=start?{start,end:new Date(Date.parse(start)+30*60_000).toISOString()}:defaultCalendarInstants(day,data.now,'reminder');dialog({type:'calendar',...span,calendarMode:'reminder'});};
 const range=(start:string,end:string,calendarMode?:'reminder'|'event'|'effort')=>dialog({type:'calendar',start,end,calendarMode});
 const navigate=(direction:number)=>{if(mode==='month'){const d=new Date(`${date}T12:00:00`);d.setDate(1);d.setMonth(d.getMonth()+direction);setDate(localDate(d));}else setDate(shiftDate(date,direction*(mode==='week'?7:1)));};
 const showNow=()=>{const now=new Date(data.now);setDate(localDate(now));if(mode==='month')setMode('day');viewport.jumpToHour(Math.max(0,nowHour(data.now)-1),mode==='month'?'day':mode);};
 const slots={gridTemplateColumns:`52px repeat(${dates.length},minmax(0,1fr))`};
 const compact=useMemo(()=>{
  const list=new Map<string,CalendarEntry>();
  if(mode!=='month')for(const date of dates)for(const entry of days.get(date)!.entries)if(entry.height*hourHeight/48<18)list.set(calendarEntryKey(entry),entry);
  return [...list.values()];
 },[mode,dates,days,hourHeight]);
 return <section className="page calendar-page">
  <WorkspaceContext><h2 className="context-heading">日历视图</h2><nav className="context-nav" aria-label="日历视图">{([['day','日视图',CalendarDay20Regular],['week','周视图',CalendarWeekStart20Regular],['month','月视图',CalendarMonth20Regular]] as const).map(([id,label,Icon])=><button key={id} className={mode===id?'selected':''} onClick={()=>setMode(id)}><Icon/><span>{label}</span></button>)}</nav><div className="context-section"><button className="context-link" onClick={()=>setDate(localDate(data.now))}>回到今天</button></div></WorkspaceContext>
  <header className="page-header"><div><h1>投入日历</h1></div><div className="actions"><Button onClick={()=>add()}><Add20Regular/>添加提醒</Button>{effortDay&&<Button onClick={()=>{const {start,end}=defaultCalendarInstants(effortDay,data.now,'effort');range(start,end,'effort');}}><Clock20Regular/>补记时间</Button>}{data.state.deletedSessions.length>0&&<Button onClick={openTrash}>已删除投入 ({data.state.deletedSessions.length})</Button>}</div></header>
  <div className="calendar-toolbar"><div className="date-nav"><Button subtle aria-label={mode==='month'?'上个月':'前一天或上一周期'} onClick={()=>navigate(-1)}><ChevronLeft20Regular/></Button>{mode==='month'?<strong>{date.slice(0,4)} 年 {Number(date.slice(5,7))} 月</strong>:<input type="date" aria-label="查看日期" value={date} onChange={e=>e.target.value&&setDate(e.target.value)}/>}<Button subtle aria-label={mode==='month'?'下个月':'后一天或下一周期'} onClick={()=>navigate(1)}><ChevronRight20Regular/></Button>{date!==localDate(data.now)&&<Button subtle onClick={()=>setDate(localDate(data.now))}>今天</Button>}</div>
   <div className="calendar-display-options" aria-label="显示内容"><Button subtle aria-label="定位当前时刻" title="回到今天并定位当前时间" onClick={showNow}>现在</Button>{([['effort','实际投入'],['reminder','事项提醒'],['event','事件']] as const).map(([id,label])=><button key={id} type="button" aria-label={`显示${label}`} aria-pressed={layers[id]} onClick={()=>setLayers(v=>({...v,[id]:!v[id]}))}>{layers[id]?'✓ ':''}{label}</button>)}{mode!=='month'&&<label>刻度<select aria-label="时间刻度" value={hourHeight} onChange={e=>setHourHeight(Number(e.target.value))}><option value={48}>紧凑</option><option value={72}>标准</option><option value={96}>宽松</option></select></label>}</div>
   <div className="segmented">{([['day','日'],['week','周'],['month','月']] as const).map(([v,label])=><button key={v} className={mode===v?'active':''} onClick={()=>setMode(v)}>{label}</button>)}</div></div>
  {mode==='month'?<div className="month-view"><div className="month-weekdays">{['一','二','三','四','五','六','日'].map(d=><span key={d}>周{d}</span>)}</div><div className="month-grid">{monthDates.map(d=>{
   const {totalMs:ms,done,reminders:items,events:dayEvents,plans}=days.get(d)!;
   return <div key={d} className={`month-cell ${d.slice(0,7)!==date.slice(0,7)?'other-month':''} ${d===localDate(data.now)?'today-cell':''}`} tabIndex={0} aria-label={`${d}，双击添加提醒`} onDoubleClick={e=>{if(!(e.target as HTMLElement).closest('button'))add(d);}} onContextMenu={e=>{if((e.target as HTMLElement).closest('button'))return;e.preventDefault();range(`${d}T09:00`,`${d}T09:30`);}} onKeyDown={e=>{if(e.target===e.currentTarget&&e.key==='Enter'){e.preventDefault();add(d);}}}>
    <button className="month-day" aria-label={`查看 ${d} 的投入`} onClick={()=>{setDate(d);setMode('day');}}>{Number(d.slice(8))}</button>{layers.effort&&ms>0&&<strong>{minuteText(ms)}</strong>}{done>0&&<small>完成 {done} 件事</small>}
    {plans.map(plan=><button key={calendarEntryKey(plan)} type="button" className="month-reminder calendar-plan calendar-item-color" style={colorStyle(plan.task.id)} onClick={()=>dialog({type:'work-rhythm',id:plan.task.id})}>计划 · {plan.task.title}</button>)}{dayEvents.map(t=><button className="month-reminder calendar-scheduled-event calendar-item-color" style={colorStyle(t.id)} data-item-id={t.id} key={`${t.id}-${t.eventAt}`} {...actions.entryProps('event',t.id)} onClick={()=>dialog({type:'detail',id:t.id})}>{t.recurrence?'↻ ':''}{t.eventAt!.length===10?'事件':calendarTimeSpan(t.eventAt!,null)} · {t.title}</button>)}{items.map(t=><button className="month-reminder calendar-item-color" style={colorStyle(t.id)} data-item-id={t.id} key={t.id} {...actions.entryProps('reminder',t.id)} title={`${calendarTimeSpan(reminderTime(t)!,null)} 提醒 ${t.title}`} onClick={()=>dialog({type:'detail',id:t.id})}>{calendarTimeSpan(reminderTime(t)!,null)} · {t.title}</button>)}</div>;
  })}</div></div>:<>
   <div className="calendar-head" style={slots}><span/>{dates.map(d=><button key={d} className={d===localDate(data.now)?'today':''} onClick={()=>{setDate(d);setMode('day');}}><span>{dateLabel(d)}{axes.get(d)?.special&&<small className="calendar-dst-day"> · {axes.get(d)!.length/60} 小时</small>}</span><strong>{minuteText(days.get(d)!.totalMs)}</strong></button>)}</div>
   <div className="calendar-all-day">{events.filter(t=>t.eventAt?.length===10&&dates.includes(t.eventAt)).map(t=><button key={`${t.id}-${t.eventAt}`} className="calendar-item-color calendar-scheduled-event" style={colorStyle(t.id)} data-item-id={t.id} {...actions.entryProps('event',t.id)} onClick={()=>dialog({type:'detail',id:t.id})}>{t.recurrence?'↻ ':''}{t.eventAt} · {t.title}</button>)}</div>
   {compact.length>0&&<CalendarShortRecords records={compact} grid={scrollRef} hourHeight={hourHeight} presentation={presentation}/>}
   <div ref={scrollRef} className="calendar-scroll" onScroll={viewport.onScroll}><div className="calendar-hours" style={slots}><div className="hour-labels" style={{height:24*hourHeight}}>{(mode==='day'?axes.get(date)!.ticks:regularCalendarTicks).map(t=><span key={t.minute} title={t.full} style={{top:t.minute/(mode==='day'?axes.get(date)!.length:1440)*24*hourHeight}}>{t.label}</span>)}</div>{dates.map(d=><CalendarDayColumn key={d} axis={axes.get(d)!} inlineTicks={mode!=="day"} hourHeight={hourHeight} now={data.now} onRange={range} onReminder={remindAt=>add(d,remindAt)}>
    {days.get(d)!.entries.map(entry=><CalendarTimeEntry key={calendarEntryKey(entry)} entry={entry} hourHeight={hourHeight} presentation={presentation}/>)}</CalendarDayColumn>)}</div></div>
   {unknown.length>0&&<div className="untimed"><strong>时间未指定</strong>{unknown.map(s=><button key={s.id} className="calendar-item-color" data-item-id={s.taskId??undefined} style={colorStyle(s.taskId)} {...actions.entryProps('effort',s.id)} onClick={()=>actions.showRecord(s.id)}>{s.date.slice(5)} · {sessionTitle(data.state,s.taskId)} · {minuteText(s.durationMs)}</button>)}</div>}
  </>}
  <footer className="calendar-guide"><p className="calendar-legend" aria-label="日历图例"><span>实色 · 实际投入</span><span>虚线 · 提醒</span><span>○ · 事件</span>{rangeDates.some(day=>days.get(day)?.plans.length)&&<span>框线 · 安排时间</span>}</p><details><summary>日历操作说明</summary><div><p>拖选时段，添加提醒、事件或补记投入。右键空白处可安排时段，双击可快速添加提醒。用 Tab 聚焦日期列，上下键每次移动 15 分钟，按住 Shift 延长或缩短选区，再按 Enter 安排。</p><p>同一事项使用同一颜色。时间块按真实时长显示；短记录以细线呈现，将鼠标移到短记录上或用 Tab 聚焦即可在上方查看名称和时间，也可展开“短记录与提醒”逐条操作。右键记录可删除。</p><p>仅真实重叠的时段并排显示，并行投入分别累计。</p></div></details></footer>
  {overlays}
 </section>;
}
