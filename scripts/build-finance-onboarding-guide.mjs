import {readFile,mkdir,writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {chromium} from "@playwright/test";

const output=resolve(".local/finance-onboarding/deliverables");
await mkdir(output,{recursive:true});
const source=await readFile("docs/TPA_FINANCE_CLIENT_ONBOARDING.md","utf8");
const guideVersion=/^Version ([\d.]+)/m.exec(source)?.[1] || "1.0";
const escape=value=>value.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
const inline=value=>escape(value).replace(/\*\*(.+?)\*\*/g,"<strong>$1</strong>").replace(/\[([^\]]+)\]\((https:\/\/[^)]+)\)/g,'<a href="$2">$1</a>');
function render(part){
  const lines=part.trim().split(/\r?\n/);let html="",i=0;
  while(i<lines.length){const line=lines[i];
    if(!line.trim()){i++;continue;}
    if(line.startsWith("# ")){html+=`<h1>${inline(line.slice(2))}</h1>`;i++;continue;}
    if(line.startsWith("## ")){html+=`<h2>${inline(line.slice(3))}</h2>`;i++;continue;}
    if(line.startsWith("|")){
      const rows=[];while(i<lines.length&&lines[i].startsWith("|"))rows.push(lines[i++]);
      const cells=row=>row.slice(1,-1).split("|").map(x=>x.trim());
      html+='<table class="cols-'+cells(rows[0]).length+'"><thead><tr>'+cells(rows[0]).map(x=>`<th>${inline(x)}</th>`).join("")+"</tr></thead><tbody>";
      for(const row of rows.slice(2))html+="<tr>"+cells(row).map(x=>`<td>${inline(x)||"&nbsp;"}</td>`).join("")+"</tr>";
      html+="</tbody></table>";continue;
    }
    if(/^(?:- |\d+\. )/.test(line)){
      const ordered=/^\d/.test(line),tag=ordered?"ol":"ul";html+=`<${tag}>`;
      while(i<lines.length&&/^(?:- |\d+\. )/.test(lines[i]))html+=`<li>${inline(lines[i++].replace(/^(?:- |\d+\. )/,""))}</li>`;
      html+=`</${tag}>`;continue;
    }
    const paragraph=[];while(i<lines.length&&lines[i].trim()&&!/^(?:#|\||- |\d+\. )/.test(lines[i]))paragraph.push(lines[i++]);
    html+=`<p>${inline(paragraph.join(" "))}</p>`;
  }
  return html;
}
const titles=["Start here","Setup 1-6","Setup 7-12","Try the journey","Coverage & next steps","Your feedback"];
const questions=["Name / role","Date, environment, version, device / browser","Task results: Pass, Blocked or Not tested","Could you follow the guide without a call?","Section / screen and action","Expected result and actual result","Exact error and repeatable steps","Most important missing capability and impact","Decision: another test, needs correction, or setup help"];
const html=`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>TPA Finance - first review guide</title><style>
*{box-sizing:border-box}body{margin:0;background:#eff2f4;color:#17283e;font:15px/1.5 Arial,sans-serif}nav{position:sticky;top:0;background:#142b43;color:white;padding:12px 20px;display:flex;gap:14px;flex-wrap:wrap;z-index:2}nav a{color:white;font-size:12px;text-decoration:none}nav button{margin-left:auto}button{border:1px solid #b3c0cb;border-radius:6px;padding:8px 14px;cursor:pointer;background:white;color:#142b43;font-weight:700}main{max-width:880px;margin:24px auto}article{background:white;padding:40px 48px;margin:22px 0;border:1px solid #d9e0e5;border-radius:10px;scroll-margin-top:70px}h1{font-size:29px;line-height:1.16;letter-spacing:-.7px;margin:8px 0 18px}h2{font-size:17px;line-height:1.25;margin:22px 0 8px;color:#17465e}p{margin:9px 0;overflow-wrap:anywhere}li{margin:6px 0}a{color:#125a78}strong{color:#142b43}table{table-layout:fixed;border-collapse:collapse;width:100%;margin:15px 0;font-size:12.5px;line-height:1.4}th,td{border:1px solid #d9e0e5;padding:9px;text-align:left;vertical-align:top;overflow-wrap:anywhere}th{background:#eaf0f4;color:#142b43}td:first-child{font-weight:700}.cols-3 th:first-child{width:22%}.cols-2 th:first-child{width:28%}#page-6 .cols-3 th:first-child{width:40%}#page-6 .cols-3 th:nth-child(2){width:12%}tr:nth-child(even){background:#fafbfc}.page-label{font-size:10px;font-weight:700;letter-spacing:1.5px;color:#65798b;text-transform:uppercase}.feedback-form{border-top:2px solid #c9d5df;margin-top:22px;padding-top:8px}.feedback-form label{display:block;font-size:13px;font-weight:700;margin:15px 0 5px}input,textarea{font:inherit;width:100%;border:1px solid #aabac6;border-radius:5px;padding:9px;background:#fbfcfd}textarea{min-height:72px}.feedback-form button{margin-top:15px;background:#142b43;color:white}.screen-note{font-size:12px;color:#526477}
@page{size:A4;margin:16mm 16mm 17mm}@media print{body{background:white;font-size:10.5pt;line-height:1.35}nav,.feedback-form{display:none}main{margin:0;max-width:none}article{padding:0;border:0;border-radius:0;margin:0;break-before:page}article:first-child{break-before:auto}h1{font-size:23pt;margin-top:6px;margin-bottom:12px}h2{font-size:13pt;margin-top:16px;margin-bottom:6px;break-after:avoid}p{margin:6px 0;orphans:3;widows:3}table{font-size:9pt;line-height:1.3;margin:10px 0}th,td{padding:6px}thead{display:table-header-group}tr{break-inside:avoid}li{margin:4px 0}a{color:inherit;text-decoration:underline}.page-label{font-size:8pt}.screen-note{font-size:9pt}}
@media(max-width:600px){main{margin:12px}article{padding:24px 18px}h1{font-size:25px}table{font-size:11px}th,td{padding:6px}nav{position:static}}
</style><nav aria-label="Guide sections">${titles.map((title,i)=>`<a href="#page-${i+1}">${title}</a>`).join("")}<button id="print" type="button">Print / Save PDF</button></nav><main>${source.split(/^---\s*$/m).map((part,i)=>`<article id="page-${i+1}"><div class="page-label">TPA Finance - client review - part ${i+1} of 6</div>${render(part)}${i===5?`<section class="feedback-form" aria-label="Type your feedback"><h2>Type your feedback here</h2><p class="screen-note">This stays in your browser until you download it. Nothing is sent or autosaved.</p>${questions.map((q,n)=>`<label for="answer-${n}">${q}</label><textarea id="answer-${n}" data-question="${escape(q)}"></textarea>`).join("")}<button id="download" type="button">Download feedback</button><p id="feedback-status" role="status"></p></section>`:""}</article>`).join("")}</main><script>
document.getElementById('print').addEventListener('click',()=>window.print());
document.getElementById('download').addEventListener('click',()=>{
 const answers=Array.from(document.querySelectorAll('[data-question]')).map(el=>el.dataset.question+'\\n'+(el.value.trim()||'Not answered')).join('\\n\\n');
 const blob=new Blob(['TPA FINANCE - FIRST FEEDBACK\\nGuide version ${guideVersion}, 25 December 2026\\n\\n'+answers],{type:'text/plain;charset=utf-8'});
 const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='TPA-Finance-First-Feedback.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 document.getElementById('feedback-status').textContent='Feedback file downloaded. Return it through your agreed channel.';
});</script></html>`;
const file=resolve(output,"TPA-Finance-First-Review.html");await writeFile(file,html);
const browser=await chromium.launch({headless:true});
try{const page=await browser.newPage();await page.goto(pathToFileURL(file).href);
 await page.pdf({path:resolve(output,"TPA-Finance-First-Review.pdf"),printBackground:true,preferCSSPageSize:true,displayHeaderFooter:true,headerTemplate:"<span></span>",footerTemplate:'<div style="font:9px Arial;width:100%;text-align:center;color:#607080">TPA Finance - first review guide <span class="pageNumber"></span> / <span class="totalPages"></span></div>'});
 await page.locator("#answer-0").fill("Synthetic document review");
 const downloadPromise=page.waitForEvent("download");await page.getByRole("button",{name:"Download feedback",exact:true}).click();
 const download=await downloadPromise;await download.saveAs(resolve(output,"..","feedback-export-test.txt"));
 const saved=await readFile(resolve(output,"..","feedback-export-test.txt"),"utf8");if(!saved.includes("Synthetic document review"))throw Error("Feedback export missing answer");
 if(!saved.includes("\n\n"))throw Error("Feedback export lost newlines");
 await page.setViewportSize({width:390,height:844});await page.goto(pathToFileURL(file).href);
 if(!await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))throw Error("Guide overflows phone viewport");
 console.log("Guide HTML, PDF, offline feedback download and phone layout: PASS");
}finally{await browser.close();}
