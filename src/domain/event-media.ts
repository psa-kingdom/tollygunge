import { matchesFileSignature,MAX_DOCUMENT_BYTES } from "./documents";
export const MAX_EVENT_MEDIA_BYTES=20*1024*1024;
export const eventMediaTypes=["video/mp4","audio/mpeg","audio/wav"];
export function validateEventMedia(bytes:Uint8Array,contentType:string,type:string){
 const media=eventMediaTypes.includes(contentType),limit=media?MAX_EVENT_MEDIA_BYTES:MAX_DOCUMENT_BYTES;
 if(!bytes.length||bytes.length>limit)throw Error(media?"Choose a recording up to 20 MB, or use an HTTPS video link.":"Choose a document or compressed photo up to 5 MB.");
 if(type==="photos"&&!["image/jpeg","image/png"].includes(contentType))throw Error("Event photos must be JPEG or PNG.");
 if(contentType==="video/mp4"&&type!=="video"||contentType.startsWith("audio/")&&type!=="audio")throw Error("Choose the matching audio or video resource type.");
 if(["audio","video"].includes(type)&&!media)throw Error("Choose a supported recording or an HTTPS link.");
 const prefix=(s:string,at=0)=>[...s].every((c,i)=>bytes[at+i]===c.charCodeAt(0));
 const presentation=contentType==="application/vnd.openxmlformats-officedocument.presentationml.presentation";
 const valid=contentType==="video/mp4"?bytes.length>=16&&prefix("ftyp",4):contentType==="audio/mpeg"?bytes.length>=10&&(prefix("ID3")||bytes[0]===255&&(bytes[1]&224)===224):contentType==="audio/wav"?bytes.length>=44&&prefix("RIFF")&&prefix("WAVE",8):presentation?type==="presentation"&&[80,75,3,4].every((n,i)=>bytes[i]===n)&&new TextDecoder().decode(bytes).includes("ppt/presentation.xml"):matchesFileSignature(bytes,contentType);
 if(!valid)throw Error("File signature does not match its resource type.");
}
