import Image from "next/image";
export type EventResource={id:string;title:string;description?:string;type:string;content_type:string|null};
export function EventResourceList({resources}:{resources:EventResource[]}){
 const photos=resources.filter(r=>r.type==="photos"&&["image/jpeg","image/png"].includes(r.content_type||"")),other=resources.filter(r=>!photos.includes(r));
 return <>{photos.length>0&&<section className="content-section"><h3>Event gallery · {photos.length} photos</h3><div className="public-event-grid">{photos.map(r=><figure key={r.id} className="public-event-photo">
  <Image unoptimized width={480} height={320} loading="lazy" src={`/api/event-assets/${r.id}?view=photo`} alt={r.title} style={{width:"100%",height:240,objectFit:"cover"}}/><figcaption>{r.title}</figcaption>
 </figure>)}</div></section>}
 {other.length>0&&<section className="content-section"><h3>Session resources</h3>{other.map(r=><article key={r.id} className="event-upload-section"><h4>{r.title}</h4>{r.description&&<p>{r.description}</p>}
  {r.content_type==="video/mp4"&&<video controls preload="none" style={{width:"100%",maxHeight:420}} aria-label={r.title}><source src={`/api/event-assets/${r.id}?view=media`} type="video/mp4"/></video>}
  {r.content_type?.startsWith("audio/")&&<audio controls preload="none" aria-label={r.title} style={{width:"100%"}}><source src={`/api/event-assets/${r.id}?view=media`} type={r.content_type}/></audio>}
  <a href={`/api/event-assets/${r.id}`} target="_blank" rel="noopener noreferrer">{r.content_type?"Download resource":"Open recording or resource link"}</a>
 </article>)}</section>}</>;
}
