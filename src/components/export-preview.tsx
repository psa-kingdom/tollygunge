"use client";

import { useEffect, useState } from "react";
import { ProfileInspector } from "./profile-preview";

type Sheet = { name: string; rows: string[][]; total: number };
type Preview = { url: string; sheets?: Sheet[] };

export function ExportPreview({ href, file, filename, onClose }: { href?: string; file?: Blob; filename: string; onClose: () => void }) {
  const [preview, setPreview] = useState<Preview>();
  const [error,setError] = useState("");
  const [sheetIndex,setSheetIndex] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let objectUrl: string | undefined;
    async function load() {
      try {
        let blob = file;
        if (!blob) {
          if (!href) throw Error("Could not open this export.");
          const response = await fetch(href,{signal:controller.signal,cache:"no-store"});
          if (!response.ok) throw Error((await response.json().catch(() => null))?.error || "Could not open this export.");
          blob = await response.blob();
        }
        let sheets: Sheet[] | undefined;
        if (filename.endsWith(".xlsx")) {
          const { default: ExcelJS } = await import("exceljs");
          const book = new ExcelJS.Workbook();
          await book.xlsx.load(await blob.arrayBuffer());
          sheets = book.worksheets.map(sheet => {
            const rows: string[][] = [];
            sheet.eachRow({includeEmpty:true},(row,index) => {
              if (index <= 100) rows.push(Array.from({length:sheet.columnCount},(_,i) => {
                const cell = row.getCell(i+1);
                return typeof cell.value === "number" && cell.numFmt?.includes("0.00")
                  ? cell.value.toLocaleString("en-IN",{minimumFractionDigits:2,maximumFractionDigits:2}) : cell.text;
              }));
            });
            return {name:sheet.name,rows,total:sheet.rowCount};
          });
        }
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        setPreview({url:objectUrl,sheets});
      } catch (failure) {
        if (!controller.signal.aborted) setError((failure as Error).message);
      }
    }
    void load();
    return () => {controller.abort();if (objectUrl) URL.revokeObjectURL(objectUrl);};
  },[file,filename,href]);
  const sheet = preview?.sheets?.[sheetIndex];
  return <ProfileInspector modal label="Export preview" barLabel="Export preview" onClose={onClose}>
    {error && <p role="alert">{error}</p>}
    {!error && !preview && <p role="status">Preparing preview…</p>}
    {preview && <>
      <div className="action-row">
        <a className="button secondary" href={preview.url} download={filename}>Download {sheet ? "Excel" : "PDF"}</a>
        {preview.sheets && <label>Worksheet <select value={sheetIndex} onChange={event => setSheetIndex(Number(event.target.value))}>
          {preview.sheets.map((item,index) => <option key={item.name} value={index}>{item.name}</option>)}
        </select></label>}
      </div>
      {sheet ? <>
        {sheet.total > sheet.rows.length && <p>Previewing the first {sheet.rows.length} rows of {sheet.total}. The download includes all rows.</p>}
        <div className="table-scroll" tabIndex={0} role="region" aria-label={sheet.name}>
          <table className="operations-table"><tbody>{sheet.rows.map((row,index)=>
            <tr key={index}>{row.map((cell,column)=><td key={column}>{cell}</td>)}</tr>
          )}</tbody></table>
        </div>
      </> : <iframe title="PDF export preview" src={preview.url} style={{border:0,width:"100%",height:"65dvh"}} />}
    </>}
  </ProfileInspector>;
}

export function PreviewSpreadsheetButton({ href, filename, children }: { href: string; filename: string; children: React.ReactNode }) {
  const [open,setOpen] = useState(false);
  return <>
    <button type="button" className="button secondary" onClick={() => setOpen(true)}>{children}</button>
    {open && <ExportPreview href={href} filename={filename} onClose={() => setOpen(false)} />}
  </>;
}
