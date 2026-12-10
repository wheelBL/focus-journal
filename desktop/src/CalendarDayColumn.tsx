import React,{useEffect,useRef,useState} from 'react';
import {slotMinute,selectionRange,minuteInput} from './calendar-selection';

interface Props {day:string;hourHeight:number;now:string;onRange:(start:string,end:string)=>void;onReminder:(at:string)=>void;children:React.ReactNode}
export function CalendarDayColumn({day,hourHeight,now,onRange,onReminder,children}:Props){
 const ref=useRef<HTMLDivElement>(null),drag=useRef<{id:number;anchor:number;edge:number;y:number;startY:number;moved:boolean}|null>(null);
 const [range,setRange]=useState<ReturnType<typeof selectionRange>|null>(null);
 const lastMinute=useRef<number|null>(null),[keyboard,setKeyboard]=useState<{anchor:number;edge:number}|null>(null);
 const frame=useRef<number|null>(null),height=hourHeight*24;
 const cancel=()=>{const d=drag.current;drag.current=null;if(frame.current!==null)cancelAnimationFrame(frame.current);frame.current=null;setRange(null);if(d&&ref.current?.hasPointerCapture(d.id))ref.current.releasePointerCapture(d.id);};
 useEffect(()=>()=>{if(frame.current!==null)cancelAnimationFrame(frame.current);},[]);
 const update=(y:number)=>{
  const d=drag.current,el=ref.current;if(!d||!el)return;
  const moved=d.moved||Math.abs(y-d.startY)>4;d.y=y;
  if(!moved)return;
  const r=el.getBoundingClientRect(),edge=Math.max(0,Math.min(1440,Math.round((y-r.top)/Math.max(r.height,1)*96)*15));
  if(d.moved&&edge===d.edge)return;
  d.moved=true;d.edge=edge;setRange(selectionRange(day,d.anchor,edge));
 };
 const edgeScroll=()=>{
  const d=drag.current,scroll=ref.current?.closest('.calendar-scroll');if(!d?.moved||!scroll)return null;
  const r=scroll.getBoundingClientRect();if(r.height<=0)return null;
  const delta=d.y<r.top+28?-10:d.y>r.bottom-28?10:0;
  return delta&&!(delta<0&&scroll.scrollTop<=0)&&!(delta>0&&scroll.scrollTop+scroll.clientHeight>=scroll.scrollHeight)?{scroll,delta,y:d.y}:null;
 };
 const autoScroll=()=>{
  frame.current=null;const edge=edgeScroll();if(!edge)return;
  const before=edge.scroll.scrollTop;edge.scroll.scrollTop+=edge.delta;
  if(edge.scroll.scrollTop!==before){update(edge.y);frame.current=requestAnimationFrame(autoScroll);}
 };
 const openAt=(y:number)=>{const r=ref.current!.getBoundingClientRect(),from=slotMinute(y-r.top,r.height);onRange(minuteInput(day,from),minuteInput(day,Math.min(1440,from+30)));};
 const firstMinute=()=>{
  const scroll=ref.current?.closest('.calendar-scroll');
  return lastMinute.current??Math.max(0,Math.min(1425,Math.round(((scroll?.scrollTop??0)/hourHeight*60+30)/15)*15));
 };
 const keepCursorInView=(minute:number)=>{
  const scroll=ref.current?.closest('.calendar-scroll');if(!scroll?.clientHeight)return;
  const top=minute/60*hourHeight;
  if(top<scroll.scrollTop+12)scroll.scrollTop=top-12;
  else if(top>scroll.scrollTop+scroll.clientHeight-30)scroll.scrollTop=top-scroll.clientHeight+30;
 };
 const keyboardRange=(from:number,to:number)=>selectionRange(day,from,to===from?Math.min(1440,from+30):to);
 const keyRange=keyboard&&keyboardRange(keyboard.anchor,keyboard.edge);
 const today=new Date(now),current=day===`${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}-${String(today.getDate()).padStart(2,'0')}`;
 return <div ref={ref} className={`day-column ${range?'is-selecting':''}`} style={{height}} tabIndex={0} aria-label={`${day}，拖选时段或双击添加提醒`} aria-description="上下方向键每次移动 15 分钟，按住 Shift 可选取时段，按 Enter 安排。"
  onFocus={e=>{if(e.target!==e.currentTarget||drag.current)return;const minute=firstMinute();setKeyboard({anchor:minute,edge:minute});}}
  onBlur={e=>{if(e.target===e.currentTarget)setKeyboard(null);}}
  onPointerDown={e=>{if(e.button!==0||e.isPrimary===false||drag.current||(e.target as HTMLElement).closest('button'))return;const r=e.currentTarget.getBoundingClientRect(),anchor=slotMinute(e.clientY-r.top,r.height);lastMinute.current=anchor;setKeyboard(null);drag.current={id:e.pointerId,anchor,edge:anchor,y:e.clientY,startY:e.clientY,moved:false};e.currentTarget.setPointerCapture(e.pointerId);e.currentTarget.focus({preventScroll:true});}}
  onPointerMove={e=>{if(drag.current?.id!==e.pointerId)return;update(e.clientY);if(frame.current===null&&edgeScroll())frame.current=requestAnimationFrame(autoScroll);}}
  onPointerUp={e=>{const d=drag.current;if(!d||d.id!==e.pointerId)return;update(e.clientY);const selected=selectionRange(day,d.anchor,d.edge),moved=d.moved;cancel();if(moved)onRange(selected.start,selected.end);}}
  onPointerCancel={cancel} onLostPointerCapture={()=>{if(drag.current)cancel();}}
  onDoubleClick={e=>{if((e.target as HTMLElement).closest('button'))return;cancel();const r=e.currentTarget.getBoundingClientRect();onReminder(minuteInput(day,slotMinute(e.clientY-r.top,r.height)));}}
  onContextMenu={e=>{if((e.target as HTMLElement).closest('button'))return;e.preventDefault();cancel();openAt(e.clientY);}}
  onKeyDown={e=>{
   if(e.key==='Escape'){cancel();setKeyboard(null);return;}if(e.target!==e.currentTarget||e.altKey||e.ctrlKey||e.metaKey)return;
   const edge=keyboard?.edge??firstMinute();
   if(e.key==='ArrowUp'||e.key==='ArrowDown'||e.key==='Home'||e.key==='End'){
    e.preventDefault();const max=e.shiftKey?1440:1425;
    const minute=e.key==='Home'?0:e.key==='End'?max:Math.max(0,Math.min(max,edge+(e.key==='ArrowUp'?-15:15)));
    lastMinute.current=Math.min(1425,minute);setKeyboard({anchor:e.shiftKey?(keyboard?.anchor??Math.min(edge,1425)):minute,edge:minute});keepCursorInView(minute);
   }else if(e.key==='Enter'||e.key==='ContextMenu'||e.key==='F10'&&e.shiftKey){
    e.preventDefault();const from=Math.min(edge,1425),selection=keyRange??keyboardRange(from,from);
    onRange(selection.start,selection.end);
   }
  }}>
  {Array.from({length:24},(_,i)=><div key={i} className="hour-line" style={{top:i*hourHeight}}/>)}{children}
  {current&&<div className="calendar-now-line" aria-label="当前时间" style={{top:(today.getHours()*60+today.getMinutes())/60*hourHeight}}/>}
  {keyboard&&keyRange&&!range&&<div className="calendar-key-slot" role="status" style={{top:keyRange.from/60*hourHeight,height:Math.max(1,(keyRange.to-keyRange.from)/60*hourHeight)}}><span>{keyRange.start.slice(11)}–{keyRange.end.slice(11)}</span></div>}
  {range&&<div className="calendar-selection" style={{top:range.from/60*hourHeight,height:(range.to-range.from)/60*hourHeight}}><strong>{range.start.slice(11)}–{range.end.slice(11)}</strong><span>{range.to-range.from} 分钟</span></div>}
 </div>;
}
