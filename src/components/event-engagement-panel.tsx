'use client';
import Image from 'next/image';
import { compressWebsitePhoto, websitePhotoHelp } from "./website-photo";
import { CopyValue } from "./portal-values";
import {useEffect,useState} from 'react';
import {api,ApiError} from './operations-client';
import {promotionKinds,type PromotionSettings} from '@/domain/event-engagement';
type Asset={id:string;event_id:string;title:string;description:string;type:string;eligibility:string;selected_members:string[];status:string;version:number;url?:string|null;content_type?:string|null;replaces_id?:string|null};
type Badge={id:string;name:string;description:string;threshold:number;icon:string;enabled:boolean;version:number};
type Promotion={version:number;settings:PromotionSettings;eligible:number;globallyEnabled:boolean;jobs:{id:string;kind:string;status:string;reason:string|null}[]};
type Review={eligible:number;sample:{name:string;email:string}[];messages:{kind:string;subject:string;body:string}[];reviewToken:string};
const emptyAsset={title:'',description:'',type:'presentation',eligibility:'attended',selectedMembers:[] as string[],status:'draft',url:''};
const assetPath='/api/staff/event-assets';

async function uploadAsset(details:Record<string,unknown> & {type?:string},file?:File){
 if(!file) return api<Asset>(assetPath,details);
 const data=new FormData();
 data.set('details',JSON.stringify(details));
 data.set('file',details.type==='photos' ? await compressWebsitePhoto(file) : file);
 return api<Asset>(assetPath,data);
}

export function EventEngagementPanel({eventId,canPromote=false,canManageFinance=false,resourcesOnly=false,eventVersion,historical=false}:{eventId:string;canPromote?:boolean;canManageFinance?:boolean;resourcesOnly?:boolean;eventVersion?:number;historical?:boolean}) {
 const [promotion,setPromotion]=useState<Promotion|null>(null),[assets,setAssets]=useState<Asset[]>([]),[members,setMembers]=useState<{id:string;name:string}[]>([]),[badges,setBadges]=useState<Badge[]>([]),[asset,setAsset]=useState<Asset|null>(null),[form,setForm]=useState(historical ? {...emptyAsset,eligibility:"members"} : emptyAsset),[file,setFile]=useState<File|null>(null),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
 const [publicPage,setPublicPage]=useState(false);
 const [canFinance,setCanFinance]=useState(canManageFinance);
 const [loaded,setLoaded]=useState(false);
 const [photoFeedback,setPhotoFeedback]=useState('');
 const [photosUploaded,setPhotosUploaded]=useState(false);
 const [resourceTitle,setResourceTitle]=useState('');
 const [resourceSaved,setResourceSaved]=useState(false);
 const [links,setLinks]=useState<{id:number;url:string}[]>([]);
 const [nextLinkId,setNextLinkId]=useState(0);
 const [review,setReview]=useState<Review|null>(null);
 useEffect(()=>{let active=true;Promise.all([resourcesOnly ? Promise.resolve(null) : api<Promotion>(`/api/staff/event-promotions?eventId=${eventId}`),api<{assets:Asset[];members:{id:string;name:string}[];publicPage:boolean;canManageFinance:boolean}>(`${assetPath}?eventId=${eventId}`),resourcesOnly ? Promise.resolve([]) : api<Badge[]>('/api/staff/event-badges')]).then(([p,a,b])=>{if(active){setPromotion(p);setAssets(a.assets);setPublicPage(a.publicPage);setCanFinance(a.canManageFinance??canManageFinance);setMembers(a.members);setBadges(b);setAsset(null);setForm(historical ? {...emptyAsset,eligibility:a.publicPage ? "public" : "members"} : emptyAsset);setFile(null);setReview(null);setLoaded(true);}}).catch(e=>{if(active)setMessage(e.message);});return()=>{active=false;};},[eventId,resourcesOnly,historical,canManageFinance]);
 async function run(work:()=>Promise<void>){setBusy(true);setMessage('');try{await work();}catch(e){setMessage(e instanceof Error?e.message:'Unable to save.');}finally{setBusy(false);}}
 async function refreshAssets(){
  setAssets((await api<{assets:Asset[]}>(`${assetPath}?eventId=${eventId}`)).assets);
 }
 function editAsset(row:Asset|null){setAsset(row);setForm(row?{title:row.title,description:row.description,type:row.type,eligibility:row.eligibility,selectedMembers:row.selected_members,status:row.status,url:row.url??''}:historical ? {...emptyAsset,eligibility:publicPage ? "public" : "members"} : emptyAsset);setFile(null);}
 const uploadDefaults={eventId,status:'published',eligibility:historical&&!publicPage?'members':'public'};
 return <section className="content-section event-engagement"><h3>{resourcesOnly ? "Photos and session resources" : "Promotion and member resources"}</h3>
  {promotion&&<details><summary>Event promotion</summary><p>Eligible active members who have not registered: {promotion.eligible}. {promotion.globallyEnabled?'Promotion worker enabled.':'Promotion delivery paused globally.'} Existing attendee reminders remain separate.</p>
   <fieldset disabled={busy||!canPromote}><legend>Promotional messages</legend>{promotionKinds.map(kind=><label key={kind}><input type="checkbox" checked={promotion.settings[kind]} onChange={e=>setPromotion({...promotion,settings:{...promotion.settings,[kind]:e.target.checked}})}/>{({registration_open:'Registration open',capacity_pressure:'Seats filling',final_reminder:'Final registration reminder',upcoming:'Upcoming event'})[kind]}</label>)}
    <label>Seats filling threshold (%)<input type="number" min={1} max={99} value={promotion.settings.capacityPercent} onChange={e=>setPromotion({...promotion,settings:{...promotion.settings,capacityPercent:Number(e.target.value)}})}/></label>
    <label>Minutes before registration closes<input type="number" min={15} max={10080} value={promotion.settings.finalMinutes} onChange={e=>setPromotion({...promotion,settings:{...promotion.settings,finalMinutes:Number(e.target.value)}})}/></label>
    <label>Minutes before event starts<input type="number" min={15} max={10080} value={promotion.settings.upcomingMinutes} onChange={e=>setPromotion({...promotion,settings:{...promotion.settings,upcomingMinutes:Number(e.target.value)}})}/></label>
    <button type="button" className="button secondary" onClick={()=>void run(async()=>{await api('/api/staff/event-promotions',{eventId,version:promotion.version,settings:promotion.settings});setPromotion(await api(`/api/staff/event-promotions?eventId=${eventId}`));setReview(null);setMessage('Promotion settings saved. Review and approve the saved audience before scheduling.');})}>Save promotion settings</button>
    <button type="button" className="button secondary" onClick={()=>void run(async()=>{setReview(await api('/api/staff/event-promotions',{eventId,version:promotion.version,action:'review'}));})}>Review saved promotion</button>
   </fieldset>{!canPromote&&<p>Saving promotion requires event and communications permissions.</p>}
   {review&&<section className="notice"><h4>Review saved audience and messages</h4><p>{review.eligible} eligible members. Eligibility will be checked again at delivery.</p>{review.sample.map(p=><p key={p.email}>{p.name} · <CopyValue value={p.email} /></p>)}{review.messages.map(m=><div key={m.kind}><strong>{m.subject}</strong><p className="prose-text">{m.body}</p></div>)}<button type="button" className="button" disabled={busy||!canPromote} onClick={()=>void run(async()=>{await api('/api/staff/event-promotions',{eventId,version:promotion.version,action:'approve',reviewToken:review.reviewToken});setReview(null);setPromotion(await api(`/api/staff/event-promotions?eventId=${eventId}`));setMessage('Saved promotion approved. The global switch controls scheduling and delivery.');})}>Approve saved promotion schedule</button></section>}
   <button type="button" disabled={busy} className="button secondary" onClick={()=>void run(async()=>{setPromotion(await api(`/api/staff/event-promotions?eventId=${eventId}`));})}>Refresh audience and delivery</button>
   {promotion.jobs.map(job=><p key={job.id}>{job.kind.replaceAll('_',' ')} · {job.status}{job.reason?' · '+job.reason:''}</p>)}
  </details>}
  {resourcesOnly && <>
   {loaded&&<p>{historical&&!publicPage ? 'Uploads are available to active members. Public access requires a published event page.' : 'Uploads appear on the website for publicly listed events.'}</p>}
   <section className="event-upload-section">
    <h4>Event gallery photos <small>(optional)</small></h4>
    <p>Add several photos at once or return later to append more. Gallery uploads do not replace the cover image or earlier photos.</p>
    <label>Upload photos
     <small>{websitePhotoHelp}</small>
     <input type="file" multiple accept="image/jpeg,image/png,image/webp" aria-describedby="event-photo-feedback" disabled={!loaded||busy} onChange={e=>{
      if(!loaded||busy) return;
      const photos=Array.from(e.currentTarget.files??[]);
      e.currentTarget.value='';
      if(!photos.length) return;
      setPhotosUploaded(false);
      setPhotoFeedback('Uploading photos…');
      void run(async()=>{
       let uploaded=0;
       const errors=new Set<string>();
       for(const photo of photos){
        const title=photo.name.replace(/\.[^.]+$/,'').trim().slice(0,120);
        try{
         await uploadAsset({...uploadDefaults,title:title.length>=2?title:'Event photo',type:'photos'},photo);
         uploaded++;
        }catch(error){
         if(error instanceof ApiError && (error.status??0)>=500){
          errors.add('Photo storage is unavailable. Try again.');
          break;
         }
         errors.add(error instanceof Error ? error.message : 'Photo upload failed. Try again.');
        }
       }
       setPhotoFeedback([`${uploaded} of ${photos.length} photos uploaded.`,...Array.from(errors).slice(0,2)].join(' '));
       setPhotosUploaded(uploaded===photos.length);
       if(uploaded) await refreshAssets();
      });
     }}/>
    </label>
    <p id="event-photo-feedback" role="status" className="event-upload-feedback">
     {photosUploaded&&<span className="event-upload-check" aria-hidden="true">✓</span>}{photoFeedback}
    </p>
   </section>
   <section className="event-upload-section">
    <h4>Resources <small>(optional)</small></h4>
    <form onSubmit={e=>{
     e.preventDefault();
     setResourceSaved(false);
     const uploadForm=e.currentTarget;
     const selected=new FormData(uploadForm).get('resourceFile');
     const resourceFile=selected instanceof File&&selected.name?selected:undefined;
     const urls=links.map(link=>link.url.trim()).filter(Boolean);
     void run(async()=>{
      if(!resourceFile&&!urls.length) throw Error('Choose a resource file or add an HTTPS link.');
      await uploadAsset({...uploadDefaults,title:resourceTitle,type:resourceFile?.type==='video/mp4'?'video':resourceFile?.type.startsWith('audio/')?'audio':resourceFile?.name.toLowerCase().endsWith('.pptx')?'presentation':urls.length&&!resourceFile?'recording':'notes',links:urls},resourceFile);
      uploadForm.reset();
      setResourceTitle('');
      setLinks([]);
      setResourceSaved(true);
      await refreshAssets();
     });
    }}>
     <fieldset disabled={!loaded||busy}>
      <label>Resource title<input required minLength={2} maxLength={120} value={resourceTitle} onChange={e=>setResourceTitle(e.target.value)}/></label>
      <label>Upload resource <small>PDF or PowerPoint up to 5 MB; MP4, MP3 or WAV up to 20 MB. Larger recordings can use an HTTPS or YouTube link.</small><input name="resourceFile" type="file" accept="application/pdf,.pptx,video/mp4,audio/mpeg,audio/wav"/></label>
      {links.map((link,index)=><div key={link.id}>
       <label>Resource link {index+1}<input type="url" maxLength={2000} placeholder="https://" value={link.url} onChange={e=>setLinks(links.map(item=>item.id===link.id?{...item,url:e.target.value}:item))}/></label>
       <button className="button secondary" type="button" aria-label={`Remove resource link ${index+1}`} onClick={()=>setLinks(links.filter(item=>item.id!==link.id))}>Remove link</button>
      </div>)}
      <div className="action-row">
       <button className="button secondary" type="button" disabled={links.length>=10} onClick={()=>{setLinks([...links,{id:nextLinkId,url:''}]);setNextLinkId(nextLinkId+1);}}>Add resource link</button>
       <button className="button" type="submit">Save resource</button>
      </div>
      <p role="status" className="event-upload-feedback">{resourceSaved&&<><span className="event-upload-check" aria-hidden="true">✓</span>Event resource saved.</>}</p>
     </fieldset>
    </form>
   </section>
  </>}
  {resourcesOnly&&assets.length>0&&<section className="event-resource-library" aria-label="Event resource library"><h4>Saved photos and resources · {assets.filter(a=>a.status!=='archived').length}</h4><p>Each item is independent. Archive hides an item while retaining its history.</p><div className="public-event-grid">{assets.filter(a=>a.status!=='archived').map(row=><article className="event-upload-section" key={row.id}>
   {row.type==='photos'&&<Image unoptimized width={480} height={320} src={`/api/event-assets/${row.id}?view=photo`} alt={row.title} loading="lazy" style={{width:'100%',height:150,objectFit:'cover'}}/>}
   <b>{row.title}</b><p>{row.type.replaceAll('_',' ')} · {row.status} · {row.eligibility}</p><button type="button" className="button secondary" onClick={()=>{editAsset(row);document.getElementById(`resource-management-${eventId}`)?.setAttribute('open','');}}>Edit or replace {row.title}</button>
  </article>)}</div></section>}
  {(!resourcesOnly || assets.length>0) && <details id={`resource-management-${eventId}`}><summary>{resourcesOnly?'Manage uploads':'Upload or manage photos and resources'}</summary>
   <label>Resource<select value={asset?.id??''} disabled={busy} onChange={e=>editAsset(assets.find(a=>a.id===e.target.value)??null)}><option value="">{resourcesOnly?'Select an upload':'New resource'}</option>{assets.map(a=><option key={a.id} value={a.id}>{a.title} · {a.status}</option>)}</select></label>
   {(!resourcesOnly || asset) && <form onSubmit={e=>{e.preventDefault();void run(async()=>{
    if(!asset&&!form.url&&!file) throw Error('Choose a file.');
    const replacing=!!asset&&(!!file||form.url!==(asset.url??''));
    if(replacing&&!file&&!form.url)throw Error('Choose a new file or recording link for the replacement.');
    const saved=await uploadAsset({...form,eventId,...(replacing?{replacesId:asset!.id,replacesVersion:asset!.version}:{id:asset?.id,version:asset?.version})},form.url?undefined:file??undefined);
    await refreshAssets();editAsset(saved);setMessage('Event resource saved.');
   });}}><fieldset disabled={busy}><legend>Resource details</legend>
    <label>Resource title<input required minLength={2} maxLength={120} value={form.title} onChange={e=>setForm({...form,title:e.target.value})}/></label>
    <label>Description<textarea maxLength={1000} value={form.description} onChange={e=>setForm({...form,description:e.target.value})}/></label>
    <label>Resource type<select value={form.type} onChange={e=>setForm({...form,type:e.target.value})}>{['presentation','notes','certificate','photos','report','speaker_material','other','video','audio','recording'].map(type=><option key={type} value={type}>{type.replaceAll('_',' ')}</option>)}</select></label>
    <label>Resource eligibility<select value={form.eligibility} onChange={e=>setForm({...form,eligibility:e.target.value})}>{[['public','Public'],['members','Active members'],['confirmed','Confirmed registrants'],['attended','Verified attendees'],['selected','Selected members'],...(canFinance?[['finance','Finance staff only']]:[])].filter(([value])=>!historical || !['confirmed','attended'].includes(value)).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
    {form.eligibility==='selected'&&<label>Selected members<select multiple value={form.selectedMembers} onChange={e=>setForm({...form,selectedMembers:Array.from(e.target.selectedOptions,o=>o.value)})}>{members.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select></label>}
    <label>Resource publication<select value={form.status} onChange={e=>setForm({...form,status:e.target.value})}>{['draft','published','archived'].map(status=><option key={status}>{status}</option>)}</select></label>
    <label>{asset?'Replace with a new HTTPS recording link (optional)':'HTTPS recording / YouTube link'}<input type="url" value={form.url} onChange={e=>{setForm({...form,url:e.target.value});setFile(null);}}/></label>
    {!form.url&&<label>{form.type === "photos" ? websitePhotoHelp : "PDF/PPTX up to 5 MB; MP4/MP3/WAV up to 20 MB"}<input required={!asset} type="file" accept={form.type === "photos" ? "image/jpeg,image/png,image/webp" : "application/pdf,.pptx,image/jpeg,image/png,video/mp4,audio/mpeg,audio/wav"} onChange={e=>setFile(e.target.files?.[0]??null)}/></label>}
    {asset&&<p>Without a new file/link, Save changes updates only the details. A replacement creates a new item and archives the original after a successful upload.</p>}
    <button className="button secondary">{asset?'Save resource changes':'Upload resource'}</button>
   </fieldset></form>}{asset&&<a className="text-link" href={`/api/event-assets/${asset.id}`}>{asset.url?'Open resource link':'Download resource'}</a>}
  </details>}
   {resourcesOnly && eventVersion !== undefined && assets.some(item =>
     item.status === "published" && item.eligibility === "public" && ["photos","notes","presentation"].includes(item.type)
   ) && <button className="button secondary" type="button" disabled={busy} onClick={() => {
     if (!window.confirm("Queue the resource update for this event’s registered participants?")) return;
     void run(async () => {
       const result = await api<{queued:number}>("/api/staff/events/operations",
         { action: "announcement.resources", eventId, version: eventVersion });
       setMessage(result.queued ? `Resource update queued for ${result.queued} registrants.` : "No new updates to queue for this release.");
     });
   }}>Notify registrants that resources are ready</button>}
  {!resourcesOnly && <details><summary>Attendance badge rules</summary><p>Rules apply across TPA events and count verified attendance only.</p>{badges.map(b=><form key={b.id} onSubmit={e=>{e.preventDefault();void run(async()=>{await api('/api/staff/event-badges',b);setBadges(await api('/api/staff/event-badges'));setMessage('Badge rule saved.');});}}><fieldset disabled={busy}><legend>{b.name}</legend>
   <label>Badge name<input required maxLength={80} value={b.name} onChange={e=>setBadges(badges.map(r=>r.id===b.id?{...r,name:e.target.value}:r))}/></label>
   <label>Badge description<input maxLength={300} value={b.description} onChange={e=>setBadges(badges.map(r=>r.id===b.id?{...r,description:e.target.value}:r))}/></label>
   <label>Attendance threshold<input type="number" min={1} max={10000} value={b.threshold} onChange={e=>setBadges(badges.map(r=>r.id===b.id?{...r,threshold:Number(e.target.value)}:r))}/></label>
   <label>Badge icon<select value={b.icon} onChange={e=>setBadges(badges.map(r=>r.id===b.id?{...r,icon:e.target.value}:r))}>{['medal','star','trophy'].map(icon=><option key={icon}>{icon}</option>)}</select></label>
   <label><input type="checkbox" checked={b.enabled} onChange={e=>setBadges(badges.map(r=>r.id===b.id?{...r,enabled:e.target.checked}:r))}/>Enabled</label><button className="button secondary">Save badge rule</button>
  </fieldset></form>)}<button type="button" className="button secondary" disabled={busy} onClick={()=>void run(async()=>{await api('/api/staff/event-badges',{name:'New milestone',description:'',threshold:1,icon:'medal',enabled:false});setBadges(await api('/api/staff/event-badges'));})}>Add badge rule</button></details>}
  <p aria-live="polite">{message}</p>
 </section>;
}
