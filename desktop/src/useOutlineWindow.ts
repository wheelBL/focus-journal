import {useLayoutEffect,useMemo,useRef,useState,type RefObject} from 'react';
/** Fixed 32px rows plus the measured inline capture form. All logical rows remain navigable. */
export function useOutlineWindow(ids:string[],pane:RefObject<HTMLDivElement|null>,extraAfter:string|null,extra:RefObject<HTMLFormElement|null>,selected:string|null,pinned:string|null){
 // Desktop rows are fixed at 32px. Above roughly three typical viewports, keep only the viewport and its overscan.
 const enabled=ids.length>64,extraIndex=useMemo(()=>extraAfter?ids.indexOf(extraAfter):-1,[ids,extraAfter]),selectedIndex=useMemo(()=>selected?ids.indexOf(selected):-1,[ids,selected]);
 const pinnedIndex=useMemo(()=>pinned?ids.indexOf(pinned):-1,[ids,pinned]);
 const [position,setPosition]=useState({top:0,height:600}),[extraHeight,setExtraHeight]=useState(0),frame=useRef<number|undefined>(undefined);
 // Keep several spare rows on both ends. Pixel-by-pixel scrolling stays native;
 // React updates only as the viewport crosses an 8-row boundary.
 const update=()=>{
  const el=pane.current;if(!el||!enabled)return;
  const top=Math.floor(el.scrollTop/(8*32))*8*32,height=el.clientHeight||600;
  setPosition(old=>old.top===top&&old.height===height?old:{top,height});
 };
 useLayoutEffect(()=>{update();if(typeof ResizeObserver==='undefined')return;const observer=new ResizeObserver(update);if(pane.current)observer.observe(pane.current);return()=>observer.disconnect();},[enabled]);
 const extraTop=(extraIndex+1)*32;
 const itemAt=(top:number)=>Math.floor((top-(extraIndex>=0&&top>extraTop?Math.min(extraHeight,top-extraTop):0))/32);
 const start=enabled?Math.max(0,Math.min(ids.length-1,itemAt(position.top)-10)):0,end=enabled?Math.min(ids.length,itemAt(position.top+position.height)+12):ids.length;
 useLayoutEffect(()=>{const el=extra.current;if(!el){if(extraIndex<0)setExtraHeight(0);return;}const measure=()=>setExtraHeight(el.getBoundingClientRect().height);measure();if(typeof ResizeObserver==='undefined')return;const observer=new ResizeObserver(measure);observer.observe(el);return()=>observer.disconnect();},[extraAfter,start,end]);
 const reveal=(id:string)=>{const at=ids.indexOf(id),el=pane.current;if(at<0||!el)return;const top=at*32+(extraIndex>=0&&at>extraIndex?extraHeight:0);if(top<el.scrollTop||top+32>el.scrollTop+el.clientHeight){el.scrollTop=Math.max(0,top-el.clientHeight/3);update();}};
 useLayoutEffect(()=>{if(enabled&&extraAfter)reveal(extraAfter);},[extraAfter,enabled]);
 useLayoutEffect(()=>{if(enabled&&pane.current&&pane.current.scrollTop>ids.length*32+extraHeight){pane.current.scrollTop=0;update();}},[ids.length,extraHeight,enabled]);
 useLayoutEffect(()=>()=>{if(frame.current!==undefined)cancelAnimationFrame(frame.current);},[]);
 // Keep a selected editor and the inline creation form mounted even if the wheel moves far away.
 // Flat, keyed children let React preserve the very same input when it re-enters the viewport.
 const slots=useMemo(()=>{
  const result:(number|{gap:number;height:number})[]=[],ranges=[[start,end]];
  for(const keep of [pinnedIndex,extraIndex])if(keep>=0&&(keep<start||keep>=end))ranges.push([keep,keep+1]);
  ranges.sort((a,b)=>a[0]-b[0]);let cursor=0;
  for(const [a,b] of ranges){
   if(b<=cursor)continue;
   if(a>cursor)result.push({gap:cursor,height:(a-cursor)*32});
   for(let i=Math.max(cursor,a);i<b;i++)result.push(i);
   cursor=b;
  }
  if(cursor<ids.length)result.push({gap:cursor,height:(ids.length-cursor)*32});
  return result;
 },[start,end,pinnedIndex,extraIndex,ids.length]);
 // A large tree still needs a Tab stop when its passive selection is outside the mounted window.
 const selectedMounted=selectedIndex>=0&&(selectedIndex>=start&&selectedIndex<end||selectedIndex===pinnedIndex||selectedIndex===extraIndex);
 const tabStop=selectedMounted?selected:ids[enabled?Math.min(ids.length-1,itemAt(position.top)+7):0];
 return {enabled,slots,tabStop,reveal,onScroll:()=>{if(!enabled||frame.current!==undefined)return;frame.current=requestAnimationFrame(()=>{frame.current=undefined;update();});}};
}
