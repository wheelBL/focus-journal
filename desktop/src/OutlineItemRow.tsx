import React,{memo,type RefObject} from 'react';
import {Folder20Regular,TextBulletListTree20Regular,ReOrderDotsVertical20Regular,ChevronRight20Regular,Alert20Regular,Calendar20Regular,Subtract20Regular,ArrowRepeatAll20Regular,Pause20Filled,Play20Filled} from '@fluentui/react-icons';
import {outlinePath,type OutlineIndex,type OutlineNode} from '../core/outline';
import {type Task,type Tag} from '../core/types';
import {isGroup,isInformation,isReminder,isEvent} from '../core/item-kind';
import {isDailyFocus} from '../core/daily-focus';
import {blockedReason} from '../core/item-state';
import {recurrenceLabel} from '../core/recurrence';
import type {ItemPresentation} from '../core/item-presentation';
import {withOperationEntry} from './operation-entry';
import {ItemStatus} from './ItemStatus';
import {EditValue} from './InlineEdit';
import {DeadlineEditor} from './DeadlineEditor';
import {TodayChoiceButton} from './WorkPlan';
import {FocusBadge} from './FocusToggle';
import {minuteText,timerText,useJournal} from './ui';
export interface OutlineRowActions {
 selectRow(id:string,event?:React.MouseEvent):void;
 select(id:string):void;
 keyboard(event:React.KeyboardEvent<HTMLDivElement>,node:OutlineNode):void;
 openMenu(id:string,x:number,y:number):void;
 toggle(id:string):void;
 complete(id:string,action:'done'|'reopen'):void;
 filterTag(nodeId:string,tagId:string):void;
 patch(node:OutlineNode,field:string,value:unknown):Promise<unknown>;
 start(node:OutlineNode):Promise<unknown>;
 planToday(id:string,selected:boolean):void;
 pointerStart(event:React.PointerEvent,node:OutlineNode):void;
 pointerMove(event:React.PointerEvent):void;
 pointerEnd(event:React.PointerEvent):void;
 cancelDrag():void;
}
interface Props {
 workspace:string;
 node:OutlineNode;depth:number;position:number;size:number;
 index:OutlineIndex;presentation:ItemPresentation;
 today:string;tags:ReadonlyMap<string,Tag>;sortReason:(id:string)=>string;editShortcut:string|null;
 rowRefs:RefObject<Map<string,HTMLDivElement>>;actions:RefObject<OutlineRowActions>;
 timer:'running'|'paused'|null;flat:boolean;expanded:boolean|undefined;
 selected:boolean;batchSelected:boolean;batchMode:boolean;tabStop:boolean;contextRow:boolean;pinned:boolean;
 noExecution:boolean;dragging:boolean;drop:'before'|'inside'|'after'|null;renameSignal:number;renameEntry:string;busy:boolean;
}
function quiet(p:Promise<unknown>){void p.catch(()=>{});}
/** Unchanged siblings keep their DOM, editing state and handlers while another branch changes. */
export const OutlineItemRow=memo(function OutlineItemRow({
 workspace,node,depth,position,size,index,presentation,today,tags,sortReason,editShortcut,rowRefs,actions,
 timer,flat,expanded,selected,batchSelected,batchMode,tabStop,contextRow,pinned,noExecution,
 dragging,drop,renameSignal,renameEntry,busy,
}:Props){
 const task=node.record as Task,hasChildren=!!index.children.get(node.id)?.length,stats=index.stats.get(node.id)!;
 const ancestors=outlinePath(index,node.id),path=ancestors.map(n=>n.title).join(' / '),showPath=flat||ancestors.some(n=>n.id!==node.id&&isInformation(n.record as Task)&&!isGroup(n.record as Task));
 const reason=sortReason(node.id),focused=isDailyFocus(task,today),pathOnly=noExecution&&!pinned;
 const blocked=!noExecution&&task.status==='open'&&!isInformation(task)?blockedReason(index,node.id):null;
 return <div ref={el=>{if(el)rowRefs.current.set(node.id,el);else rowRefs.current.delete(node.id);}} className={`outline-row ${node.kind} ${pathOnly?'weekly-path':''} ${!pathOnly&&presentation.ownOverdue?'row-overdue':''} ${!pathOnly&&focused?'daily-focus-row-mark':''} item-${task.itemType??'task'} ${depth===0?'root-row':''} ${hasChildren?'branch-row':''} ${task.status==='cancelled'||task.status==='handed-off'||task.availability==='paused'?'muted-row':''} ${selected?'selected':''} ${batchSelected?'batch-selected':''} ${task?.status==='done'?'completed':''} ${contextRow?'context-row':''} ${!pathOnly&&timer?'timing':''} ${dragging?'dragging':''} ${drop?'drop-'+drop:''}`} data-outline-id={node.id} role="treeitem" aria-description={pathOnly?'父级路径，仅用于定位匹配的子项':undefined} aria-level={depth+1} aria-posinset={position} aria-setsize={size} aria-selected={batchMode?batchSelected:selected} aria-expanded={expanded} aria-label={`${node.title}${focused?'，当前重点':''}${task?.status==='done'?'，已完成':''}`} tabIndex={tabStop?0:-1} onClick={e=>{if(!(e.target as HTMLElement).closest('button,input,textarea,select'))actions.current.selectRow(node.id,e);}} onKeyDown={e=>withOperationEntry('items.keyboard',()=>actions.current.keyboard(e,node))} onContextMenu={e=>{e.preventDefault();e.stopPropagation();actions.current.openMenu(node.id,e.clientX,e.clientY);}}>
     <div className="tree-name" style={{paddingLeft:8+Math.min(depth,7)*18}}>{depth>0&&<span className="tree-guides" aria-hidden="true" style={{width:Math.min(depth,7)*18}}/>}<button type="button" className="drag-grip" aria-label={`拖动${node.title}`} title="拖动调整嵌套；选中行后 Tab 缩进、Shift+Tab 提升层级" disabled={busy} onClick={e=>e.stopPropagation()} onPointerDown={e=>actions.current.pointerStart(e,node)} onPointerMove={e=>actions.current.pointerMove(e)} onPointerUp={e=>actions.current.pointerEnd(e)} onPointerCancel={()=>{actions.current.cancelDrag();}}><ReOrderDotsVertical20Regular/></button>{expanded!==undefined?<button className="tree-chevron" aria-expanded={expanded} aria-label={`${!expanded?'展开':'折叠'}${node.title}`} onClick={e=>{e.stopPropagation();actions.current.toggle(node.id);}}><ChevronRight20Regular aria-hidden="true"/></button>:<span className="tree-chevron invisible" aria-hidden="true"/>}
      {pathOnly?<span className="folder-icon" aria-hidden="true"><Folder20Regular/></span>:isInformation(task)?<span className="note-marker" title={isGroup(task)?'分组':isReminder(task)?'纯提醒':isEvent(task)?'事件':'笔记／信息'}>{isReminder(task)?<Alert20Regular/>:isGroup(task)?<Folder20Regular/>:isEvent(task)?<Calendar20Regular/>:<Subtract20Regular/>}</span>:task&&!noExecution?<input type="checkbox" checked={task.status==='done'} disabled={busy||task.status==='cancelled'||task.status==='handed-off'||!!task.deletedAt} aria-label={`完成${node.title}`} onClick={e=>e.stopPropagation()} onChange={()=>{actions.current.complete(node.id,task.status==='open'?'done':'reopen');}}/>:<span className="note-marker" aria-hidden="true"/>}
      <div className="tree-title" title={`${path} · ${reason}`}>{!pathOnly&&task?.isProject&&<span className="folder-icon" title="项目标记"><Folder20Regular/></span>}{!pathOnly&&!task.isProject&&presentation.branch&&<span className="branch-icon" title="包含子事项的分支"><TextBulletListTree20Regular/></span>}{!pathOnly&&focused&&<FocusBadge/>}<EditValue workspace={workspace} entity={node.id} field="title" surface="tree" label={`名称 ${node.title}`} value={node.title} double editShortcut={editShortcut} onSelect={e=>actions.current.selectRow(node.id,e)} editSignal={renameSignal} editSignalEntry={renameEntry} cancelOperation="item.rename" onSave={value=>actions.current.patch(node,'title',value)}/>{pinned&&<small className="filter-row-reason" title="不符合当前筛选，编辑期间暂时保留，不计入匹配数量">暂留</small>}{!pathOnly&&task.recurrence&&<span className="repeat-badge" title={recurrenceLabel(task.recurrence)} aria-label={`重复：${recurrenceLabel(task.recurrence)}`}><ArrowRepeatAll20Regular/></span>}{!pathOnly&&presentation.branch&&<small className="branch-count" aria-label={`包含 ${presentation.childCount} 个直接子项`} title={isGroup(task)?`${presentation.childCount} 个直接子项`:`${presentation.childCount} 个直接子项；整个分支的子事项完成 ${presentation.descendantDone} / ${presentation.descendantTasks}`}>{isGroup(task)?`${presentation.childCount} 子项`:presentation.descendantTasks?`${presentation.descendantDone}/${presentation.descendantTasks}`:`${presentation.childCount} 子项`}</small>}{depth>7&&<small>第 {depth+1} 层</small>}{showPath&&<small className="flat-path legacy-task-path">{path}</small>}{!pathOnly&&timer&&<small className="row-timer"><RowTimer id={node.id}/></small>}</div>
     </div>
     <div className="tree-status">{pathOnly||(contextRow&&!pinned)?<span className="filter-path-context" title={`仅展示匹配子项的层级，本身不匹配，不计入结果数。本项状态：${presentation.label}`}>父级路径</span>:<ItemStatus value={presentation}/>}</div>
     {!pathOnly&&<><div className="tree-tags">{task?.tagIds?.slice(0,2).map(id=>{const tag=tags.get(id);return tag&&<button className="row-tag" title={tag.name} key={id} onClick={e=>{e.stopPropagation();actions.current.filterTag(node.id,id);}}>{tag.name}</button>;})}{(task?.tagIds?.length??0)>2&&<small>+{task!.tagIds!.length-2}</small>}</div>
     <div className="tree-estimate">{task&&!isInformation(task)?(task.estimateMinutes===null?<EditValue workspace={workspace} entity={node.id} field="estimateMinutes" surface="tree" label={`估计 ${node.title}`} value="" empty="填写" type="number" onSelect={()=>actions.current.select(node.id)} onSave={value=>actions.current.patch(node,'estimateMinutes',value?Number(value):null)}/>:<span title="原始估计已保留；在详情中调整剩余估计">{task.estimateMinutes} 分</span>):<span className="muted">—</span>}</div>
     <div className="tree-effort" title={`${isGroup(task)?'历史直接投入':'本项'} ${minuteText(stats.ownMs)}；子项投入 ${minuteText(stats.totalMs-stats.ownMs)}`}>{stats.totalMs?minuteText(stats.totalMs):<span className="muted">—</span>}{hasChildren&&stats.totalMs>0&&<small>含子项</small>}</div>
     <div className="tree-date planned">{task&&!isInformation(task)?<EditValue workspace={workspace} entity={node.id} field="plannedDate" surface="tree" label={`计划开始 ${node.title}`} value={task.plannedDate??''} empty="未设置" type="date" onSelect={()=>actions.current.select(node.id)} onSave={value=>actions.current.patch(node,'plannedDate',value||null)}/>:<span className="muted">—</span>}</div>
     <div className={`tree-deadline ${presentation.ownOverdue?'overdue':''}`}>{presentation.ownOverdue&&<span className="overdue-label">逾期</span>}{!presentation.ownOverdue&&presentation.descendantOverdue>0&&<span className="child-overdue" title={`${presentation.descendantOverdue} 个子事项已逾期`}>子项逾期 {presentation.descendantOverdue}</span>}{task&&!isInformation(task)?(!presentation.descendantOverdue||task.dueAt?<DeadlineEditor label={`截止时间 ${node.title}`} value={task.dueAt} compact onSelect={()=>actions.current.select(node.id)} onSave={value=>actions.current.patch(node,'dueAt',value)}/>:null):<span className="muted">—</span>}</div>
     <div className="tree-row-actions">{!noExecution&&task.id!=='inbox'&&task.status==='open'&&!isInformation(task)&&<TodayChoiceButton task={task} today={today} compact disabled={busy||!!blocked} onChange={selected=>actions.current.planToday(node.id,selected)}/>} {!noExecution&&task.status==='open'&&!isInformation(task)&&<button className={`row-start ${timer?'active':''}`} disabled={busy||!!blocked} aria-label={`${timer?(timer==='paused'?'恢复':'暂停'):'开始'}${node.title}`} title={blocked??(timer?(timer==='paused'?'恢复计时':'暂停计时，保留已有投入'):'直接开始计时')} onClick={e=>{e.stopPropagation();quiet(withOperationEntry('items.row.timer',()=>actions.current.start(node)));}}>{timer&&timer!=='paused'?<Pause20Filled/>:<Play20Filled/>}<span>{timer?(timer==='paused'?'恢复':'暂停'):'开始'}</span></button>}</div></>}
    </div>;
});
function RowTimer({id}:{id:string}){const {data}=useJournal(),timer=data.timers.find(t=>t.taskId===id);return <>{timer?.paused?'已暂停':timer?timerText(timer.durationMs):''}</>;}
