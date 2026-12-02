import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { getMachineReadingPhotoUrl } from '../lib/api';

/** Original image only. All transforms are local CSS; nothing is written back. */
export function ReadingPhotoViewer({submissionId,onClose}:{submissionId:string;onClose:()=>void}) {
 return <PhotoViewer key={submissionId} submissionId={submissionId} onClose={onClose}/>;
}
function PhotoViewer({submissionId,onClose}:{submissionId:string;onClose:()=>void}) {
 const root=useRef<HTMLDivElement>(null),stage=useRef<HTMLDivElement>(null),close=useRef<HTMLButtonElement>(null);
 const size=useRef({w:0,h:0}),pose=useRef({scale:1,x:0,y:0,angle:0}),isFit=useRef(true);
 const pointers=useRef(new Map<number,{x:number;y:number}>());
 const [view,setView]=useState(pose.current),[loaded,setLoaded]=useState(false),[error,setError]=useState(false);
 const onCloseRef=useRef(onClose);onCloseRef.current=onClose;
 function update(next:typeof view){
   const box=stage.current;if(!box)return;
   const sideways=Math.abs(next.angle%180)===90;
   const maxX=Math.max(0,((sideways?size.current.h:size.current.w)*next.scale-box.clientWidth)/2);
   const maxY=Math.max(0,((sideways?size.current.w:size.current.h)*next.scale-box.clientHeight)/2);
   next={...next,x:Math.max(-maxX,Math.min(maxX,next.x)),y:Math.max(-maxY,Math.min(maxY,next.y))};
   pose.current=next;setView(next);
 }
 function fit(angle=pose.current.angle){
   const box=stage.current;if(!box||!size.current.w)return;
   const sideways=Math.abs(angle%180)===90;
   const scale=Math.min((box.clientWidth-24)/(sideways?size.current.h:size.current.w),(box.clientHeight-24)/(sideways?size.current.w:size.current.h),1);
   isFit.current=true;update({scale,x:0,y:0,angle});
 }
 function zoom(scale:number,cx?:number,cy?:number){
   if(!size.current.w)return;const box=stage.current!.getBoundingClientRect(),old=pose.current;
   scale=Math.max(.01,Math.min(8,scale));const x=(cx??box.left+box.width/2)-box.left-box.width/2,y=(cy??box.top+box.height/2)-box.top-box.height/2;
   isFit.current=false;update({...old,scale,x:x-(x-old.x)*scale/old.scale,y:y-(y-old.y)*scale/old.scale});
 }
 function rotate(delta:number){const angle=(pose.current.angle+delta+360)%360;if(isFit.current)fit(angle);else update({...pose.current,angle});}
 useEffect(()=>{
   const oldFocus=document.activeElement as HTMLElement,overflow=document.body.style.overflow,padding=document.body.style.paddingRight;
   const gap=window.innerWidth-document.documentElement.clientWidth;document.body.style.overflow='hidden';if(gap)document.body.style.paddingRight=gap+'px';close.current?.focus();
   const key=(e:KeyboardEvent)=>{
     if(e.key==='Escape'){e.preventDefault();e.stopPropagation();onCloseRef.current();}
     if(e.key==='Tab'){const buttons=Array.from(root.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')||[]);const first=buttons[0],last=buttons[buttons.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}}
   };
   document.addEventListener('keydown',key,true);
   const wheel=(e:WheelEvent)=>{e.preventDefault();zoom(pose.current.scale*Math.exp(-Math.max(-150,Math.min(150,e.deltaY))*.003),e.clientX,e.clientY);};
   const box=stage.current!;box.addEventListener('wheel',wheel,{passive:false});const resize=new ResizeObserver(()=>{if(isFit.current)fit();else update({...pose.current});});resize.observe(box);
   return()=>{document.body.style.overflow=overflow;document.body.style.paddingRight=padding;document.removeEventListener('keydown',key,true);box.removeEventListener('wheel',wheel);resize.disconnect();oldFocus?.focus();};
 },[]);
 const point=(e:React.PointerEvent)=>({x:e.clientX,y:e.clientY});
 function move(e:React.PointerEvent){
   const previous=pointers.current.get(e.pointerId);if(!previous)return;e.preventDefault();
   const before=[...pointers.current.values()];pointers.current.set(e.pointerId,point(e));const after=[...pointers.current.values()];
   if(before.length>=2){
     const dist=(a:typeof before)=>Math.hypot(a[1].x-a[0].x,a[1].y-a[0].y),mid=(a:typeof before)=>({x:(a[0].x+a[1].x)/2,y:(a[0].y+a[1].y)/2});
     const b=mid(before),a=mid(after);update({...pose.current,x:pose.current.x+a.x-b.x,y:pose.current.y+a.y-b.y});
     if(dist(before)>0)zoom(pose.current.scale*dist(after)/dist(before),a.x,a.y);
   }else{isFit.current=false;update({...pose.current,x:pose.current.x+e.clientX-previous.x,y:pose.current.y+e.clientY-previous.y});}
 }
 return createPortal(<div ref={root} role="dialog" aria-modal="true" aria-label="Machine reading photograph" className="fixed inset-0 z-[10000] bg-slate-950 text-white flex flex-col" style={{height:'100dvh'}}>
 <div className="flex flex-wrap items-center gap-2 p-3 bg-slate-900 border-b border-slate-700 shrink-0">
 <span className="font-semibold mr-auto">Meter photograph</span>
 <button disabled={!loaded} aria-label="Zoom out" onClick={()=>zoom(view.scale/1.25)} className="border rounded px-3 py-2">−</button>
 <span aria-live="polite" className="min-w-14 text-center">{Math.round(view.scale*100)}%</span>
 <button disabled={!loaded} aria-label="Zoom in" onClick={()=>zoom(view.scale*1.25)} className="border rounded px-3 py-2">+</button>
 <button disabled={!loaded} onClick={()=>{isFit.current=false;update({...pose.current,scale:1,x:0,y:0});}} className="border rounded px-3 py-2">Reset (100%)</button>
 <button disabled={!loaded} onClick={()=>fit()} className="border rounded px-3 py-2">Fit to Screen</button>
 <button disabled={!loaded} aria-label="Rotate left 90 degrees" onClick={()=>rotate(-90)} className="border rounded px-3 py-2">↶ 90°</button>
 <button disabled={!loaded} aria-label="Rotate right 90 degrees" onClick={()=>rotate(90)} className="border rounded px-3 py-2">↷ 90°</button>
 <button ref={close} aria-label="Close photo" onClick={onClose} className="bg-white text-slate-900 rounded px-4 py-2 font-semibold">Close</button>
 </div>
 <div ref={stage} data-testid="photo-stage" className="relative overflow-hidden flex-1 min-h-0" style={{touchAction:'none',overscrollBehavior:'contain',cursor:loaded?'grab':'default'}}
 onPointerDown={e=>{if(e.button!==0)return;pointers.current.set(e.pointerId,point(e));e.currentTarget.setPointerCapture(e.pointerId);}}
 onPointerMove={move} onPointerUp={e=>pointers.current.delete(e.pointerId)} onPointerCancel={e=>pointers.current.delete(e.pointerId)} onLostPointerCapture={e=>pointers.current.delete(e.pointerId)}
 onDoubleClick={e=>zoom(view.scale>=8?1:view.scale*2,e.clientX,e.clientY)}>
 {!loaded&&!error&&<p className="absolute inset-0 flex items-center justify-center" role="status">Loading original photograph…</p>}
 {error&&<p className="absolute inset-0 flex items-center justify-center" role="alert">Original photograph unavailable. Close and try again.</p>}
 <img src={getMachineReadingPhotoUrl(submissionId)} alt="Original hour-meter photograph" draggable={false}
 onLoad={e=>{size.current={w:e.currentTarget.naturalWidth,h:e.currentTarget.naturalHeight};setLoaded(true);fit();}} onError={()=>{setLoaded(false);setError(true);}}
 style={{position:'absolute',left:'50%',top:'50%',maxWidth:'none',width:size.current.w||'auto',height:size.current.h||'auto',visibility:loaded?'visible':'hidden',userSelect:'none',transform:`translate(-50%, -50%) translate(${view.x}px,${view.y}px) rotate(${view.angle}deg) scale(${view.scale})`,transformOrigin:'center'}}/>
 </div>
 <div className="px-3 py-2 text-xs text-slate-300 bg-slate-900 shrink-0">Original {loaded?`${size.current.w} × ${size.current.h}`:'image'} · Wheel or pinch to zoom · Drag to pan · Double-click to magnify · Up to 800%</div>
 </div>,document.body);
}
