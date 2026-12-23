"use client";
import { compressWebsitePhoto, websitePhotoHelp } from "./website-photo";
import { useEffect, useState } from "react";
import { api } from "./operations-client";
import { speakerDesignation, speakerDesignationLimit, type Speaker } from "@/domain/event-flow";
export function EventSpeakers({ speakers, onChange }: { speakers: Speaker[]; onChange: (speakers: Speaker[]) => void }) {
  const [photoError, setPhotoError] = useState("");
  const [processing, setProcessing] = useState(false);
  const [library, setLibrary] = useState<Speaker[]>([]);
  const [libraryError, setLibraryError] = useState("");
  useEffect(() => {
    let active = true;
    api<{ speakers: Speaker[] }>("/api/staff/event-speakers").then(data => { if (active) setLibrary(data.speakers); })
      .catch(() => { if (active) setLibraryError("Saved speakers could not be loaded. You can still add a new speaker."); });
    return () => { active = false; };
  }, []);
  async function preparePhoto(file: File, index: number) {
    setPhotoError("");
    setProcessing(true);
    try {
      const image = await createImageBitmap(await compressWebsitePhoto(file));
      try {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 160;
        const context = canvas.getContext("2d");
        if (!context) throw Error();
        const size = Math.min(image.width, image.height);
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, 160, 160);
        context.drawImage(image, (image.width-size)/2, (image.height-size)/2, size, size, 0, 0, 160, 160);
        update(index, { ...speakers[index], photo: canvas.toDataURL("image/jpeg", 0.8) });
      } finally { image.close(); }
    } catch (error) { setPhotoError(error instanceof Error ? error.message : "Could not read the speaker photo."); }
    finally { setProcessing(false); }
  }
  function move(i: number, step: number) {
    const next = [...speakers];
    [next[i], next[i + step]] = [next[i + step], next[i]];
    onChange(next);
  }
  function update(index: number, speaker: Speaker) {
    onChange(speakers.map((current, i) => i === index ? speaker : current));
  }
  return <div className="event-speakers">
    <label>Choose a past speaker
      <select value="" disabled={processing || speakers.length >= 6} onChange={e => {
        const speaker = library[Number(e.target.value)];
        if (speaker) onChange([...speakers, { ...speaker }]);
      }}>
        <option value="" disabled>Select a saved speaker</option>
        {library.map((speaker, i) => <option key={i} value={i}>{speaker.name} · {speakerDesignation(speaker)}</option>)}
      </select>
    </label>
    {libraryError && <p role="status">{libraryError}</p>}
    {speakers.map((speaker, i) => <fieldset key={i} disabled={processing}>
      <legend>Speaker {i + 1}</legend>
      <div className="form-grid">
        <label>Name<input required minLength={2} maxLength={60} value={speaker.name} onChange={(e) => update(i, { ...speaker, name: e.target.value })} /></label>
        <label>Designation / Organisation<input maxLength={speakerDesignationLimit} value={speakerDesignation(speaker)} onChange={(e) => update(i, { ...speaker, credentials: "", designation: undefined, organization: undefined, designationOrganisation: e.target.value })} /></label>
        <label>Description<input maxLength={500} value={speaker.description ?? ""} onChange={(e) => update(i, { ...speaker, description: e.target.value })} /></label>
        <label>Speaker photo<small>{websitePhotoHelp}</small><input type="file" accept="image/jpeg,image/png,image/webp" onChange={e => {
          const file = e.currentTarget.files?.[0];
          e.currentTarget.value = "";
          if (file) void preparePhoto(file, i);
        }} /></label>
      </div>
      {speaker.photo && <div className="action-row">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="event-speaker-photo" src={speaker.photo} alt="" />
        <button className="button secondary" type="button" onClick={() => update(i, { ...speaker, photo: undefined })}>Remove photo</button>
      </div>}
      <div className="action-row">
        <button className="button secondary" type="button" aria-label={`Move speaker ${i+1} up`} disabled={i === 0} onClick={() => move(i,-1)}>Move up</button>
        <button className="button secondary" type="button" aria-label={`Move speaker ${i+1} down`} disabled={i === speakers.length-1} onClick={() => move(i,1)}>Move down</button>
        <button className="button secondary" type="button" aria-label={`Remove speaker ${i+1}`} onClick={() => onChange(speakers.filter((_, n) => n !== i))}>Remove</button>
      </div>
    </fieldset>)}
    <button className="button secondary" type="button" disabled={processing || speakers.length >= 6} onClick={() => onChange([...speakers,{ name: "", credentials: "" }])}>Add speaker</button>
    {photoError && <p role="alert">{photoError}</p>}
    <p className="field-help">Add speaker creates a new entry. Saved event speakers are available here next time, including their photo. Up to six speakers, in the order shown.</p>
  </div>;
}
