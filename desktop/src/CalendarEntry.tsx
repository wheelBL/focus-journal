import React,{memo} from 'react';
import type {CalendarEntry} from './calendar-layout';
import {calendarEntryKey,entryTimes} from './calendar-time';
import type {useCalendarActions} from './CalendarActions';

export type CalendarEntryActions=ReturnType<typeof useCalendarActions>['entries'];
export type CalendarEntryPresentation={
 colorStyle:(id:string|null)=>React.CSSProperties;
 titleFor:(entry:CalendarEntry)=>string;
 actions:CalendarEntryActions;
 openItem:(id:string)=>void;
 openPlan?:(id:string)=>void;
};
export function entryType(entry:CalendarEntry){
 return entry.kind==='effort'?entry.session.manual?'补记投入':'计时投入':entry.kind==='reminder'?'提醒':entry.kind==='plan'?'安排时间':'事件';
}
// Stable presentation and immutable historical entries keep ticking timers from repainting weeks of history.
export const CalendarTimeEntry=memo(function CalendarTimeEntry({entry,hourHeight,presentation,compact=false,highlighted=false}:{entry:CalendarEntry;hourHeight:number;presentation:CalendarEntryPresentation;compact?:boolean;highlighted?:boolean}){
 const {actions,colorStyle,titleFor,openItem,openPlan}=presentation,isEffort=entry.kind==='effort';
 const id=isEffort?entry.session.id:entry.task.id,itemId=isEffort?entry.session.taskId:entry.task.id;
 const title=titleFor(entry),time=entryTimes(entry,compact?'short':'time'),height=entry.height*hourHeight/48,tiny=height<18,type=entryType(entry);
 const classes=`calendar-item-color ${compact?'calendar-compact-entry':'calendar-event'} ${!compact&&tiny?'calendar-tiny':''} ${entry.kind==='reminder'?'calendar-reminder':''} ${entry.kind==='event'?'calendar-scheduled-event':entry.kind==='plan'?'calendar-plan':''} ${isEffort&&entry.session.manual?'manual':''} ${itemId===null?'unassigned':''}`;
 const geometry=compact?{}:{top:entry.top*hourHeight/48,height:Math.max(entry.kind==='reminder'?2:1,height),left:`calc(${entry.lane/entry.lanes*100}% + 3px)`,width:`calc(${100/entry.lanes}% - 6px)`,right:'auto'};
 return <button className={classes} style={{...colorStyle(itemId),...geometry}} data-session-id={isEffort?id:undefined} data-item-id={itemId??undefined} data-calendar-kind={entry.kind} data-calendar-key={calendarEntryKey(entry)} data-highlighted={highlighted||undefined}
  {...(entry.kind==='plan'?{}:actions.entryProps(entry.kind,id))} title={`${type} · ${title} · ${time}${entry.kind==='plan'?'':' · 右键操作'}`} aria-label={`${title}，${type} ${time}`}
  onClick={()=>isEffort?actions.showRecord(id):entry.kind==='plan'&&openPlan?openPlan(id):openItem(id)}>
  <strong>{entry.kind==='event'?'○ ':''}{title}</strong>{(compact||height>35)&&<span>{compact?type+' · ':''}{time}</span>}
 </button>;
});
