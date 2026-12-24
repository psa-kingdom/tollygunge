"use client";
import { useEffect,useState } from "react";
import { api } from "./operations-client";
import { IstTimeInput } from "./ist-time-input";
import { istInput,istInstant } from "@/domain/event-flow";
import { useUnsavedProfile } from "./use-unsaved-profile";
type Settings={enabled:boolean;starts_at:string|null;ends_at:string|null;priority:number;version:number};
export function EventRibbonSchedule({eventId}:{eventId:string}){
 const [saved,setSaved]=useState<Settings>(),[form,setForm]=useState<Settings>(),[error,setError]=useState(""),[message,setMessage]=useState(""),[busy,setBusy]=useState(false);
 const dirty=!!form&&JSON.stringify(form)!==JSON.stringify(saved);const {dialog}=useUnsavedProfile(dirty);
 useEffect(()=>{let active=true;api<{settings:Settings|null}>(`/api/staff/event-ribbon?eventId=${eventId}`).then(d=>{if(active){const value=d.settings??{enabled:true,starts_at:null,ends_at:null,priority:0,version:0};setSaved(value);setForm(value);}}).catch(e=>{if(active)setError(e.message);});return()=>{active=false;};},[eventId]);
 const change=(patch:Partial<Settings>)=>setForm(value=>value?{...value,...patch}:value);
 return <details className="event-upload-section"><summary>Homepage event ribbon</summary>
  <p>Choose when this event appears on the landing page. The organiser, topic, venue and speakers follow the event. It stops when the event starts, or at an earlier chosen end.</p>
  {form&&<form onSubmit={async e=>{e.preventDefault();setBusy(true);setError("");try{await api("/api/staff/event-ribbon",{eventId,version:form.version,enabled:form.enabled,priority:form.priority,startsAt:form.starts_at,endsAt:form.ends_at});const d=await api<{settings:Settings}>(`/api/staff/event-ribbon?eventId=${eventId}`);setSaved(d.settings);setForm(d.settings);setMessage("Homepage ribbon settings saved. No event messages were queued.");}catch(e){setError((e as Error).message);}finally{setBusy(false);}}}>
   <fieldset disabled={busy}>
    <label><input type="checkbox" checked={form.enabled} onChange={e=>change({enabled:e.target.checked})}/>Show this event in the homepage ribbon</label>
    <label><input type="checkbox" checked={!form.starts_at} onChange={e=>change({starts_at:e.target.checked?null:new Date().toISOString()})}/>Display immediately when published</label>
    {form.starts_at&&<RibbonDate label="Ribbon start" value={form.starts_at} change={value=>change({starts_at:value})}/>}
    <label><input type="checkbox" checked={!form.ends_at} onChange={e=>change({ends_at:e.target.checked?null:new Date(Date.now()+3600000).toISOString()})}/>Keep visible until the event begins</label>
    {form.ends_at&&<RibbonDate label="Ribbon end" value={form.ends_at} change={value=>change({ends_at:value})}/>}
    <label>Priority when more than one event is scheduled<input type="number" min={0} max={1000} value={form.priority} onChange={e=>change({priority:Number(e.target.value)})}/></label>
    <small>Higher priority is shown first; ties use the earliest event. Public, published upcoming events only.</small>
    <button className="button secondary" disabled={!dirty}>Save homepage ribbon</button>
   </fieldset>
  </form>}
  {error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}{dialog}
 </details>;
}
function RibbonDate({label,value,change}:{label:string;value:string;change:(value:string)=>void}){
 const [date,time]=istInput(value).split("T");return <div className="form-grid"><label>{label} date · IST<input aria-label={`${label} date · IST`} type="date" required value={date} onChange={e=>{if(e.target.value)change(istInstant(`${e.target.value}T${time}`));}}/></label><IstTimeInput label={label} value={time} onChange={time=>{if(time)change(istInstant(`${date}T${time}`));}}/></div>;
}
