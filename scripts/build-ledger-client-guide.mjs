import { readFile, mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "@playwright/test";
const output = resolve(".local/ledger-release/deliverables");
await mkdir(output, { recursive: true });
const source = await readFile("docs/TPA_LEDGER_CLIENT_REVIEW.md", "utf8");
const escape = (value) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const inline = (value) =>
  escape(value)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\[([^\]]+)\]\((https:\/\/[^)]+)\)/g, '<a href="$2">$1</a>');
function render(part) {
  const lines = part.trim().split(/\r?\n/);
  let html = "",
    i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    if (line.startsWith("# ")) {
      html += `<h1>${inline(line.slice(2))}</h1>`;
      i++;
      continue;
    }
    if (line.startsWith("## ")) {
      html += `<h2>${inline(line.slice(3))}</h2>`;
      i++;
      continue;
    }
    if (line.startsWith("|")) {
      const rows = [];
      while (i < lines.length && lines[i].startsWith("|"))
        rows.push(lines[i++]);
      const cells = (row) =>
        row
          .slice(1, -1)
          .split("|")
          .map((x) => x.trim());
      html +=
        '<table class="cols-' +
        cells(rows[0]).length +
        '"><thead><tr>' +
        cells(rows[0])
          .map((x) => `<th>${inline(x)}</th>`)
          .join("") +
        "</tr></thead><tbody>";
      for (const row of rows.slice(2))
        html +=
          "<tr>" +
          cells(row)
            .map((x) => `<td>${inline(x) || "&nbsp;"}</td>`)
            .join("") +
          "</tr>";
      html += "</tbody></table>";
      continue;
    }
    if (/^(?:- |\d+\. )/.test(line)) {
      const ordered = /^\d/.test(line),
        tag = ordered ? "ol" : "ul";
      html += `<${tag}>`;
      while (i < lines.length && /^(?:- |\d+\. )/.test(lines[i]))
        html += `<li>${inline(lines[i++].replace(/^(?:- |\d+\. )/, ""))}</li>`;
      html += `</${tag}>`;
      continue;
    }
    const paragraph = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(?:#|\||- |\d+\. )/.test(lines[i])
    )
      paragraph.push(lines[i++]);
    html += `<p>${inline(paragraph.join(" "))}</p>`;
  }
  return html;
}

const questions = [
  "Reviewer and role",
  "Date, organisation and environment",
  "Could you follow the document without a call?",
  "Task results: Pass, Blocked or Not tested",
  "Organisation names and historic ownership",
  "TDS references, tax components, rates and effective dates",
  "Numbering, company identifiers and reviewer/poster responsibilities",
  "Book and screen; action; expected result; actual result or exact error",
  "Three priorities and impact",
  "Next step: another review, correct the flow, or setup help",
];
const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>TPA Finance - client onboarding and first feedback</title><style>
*{box-sizing:border-box}body{margin:0;background:#eff2f4;color:#17283e;font:15px/1.5 Arial,sans-serif}nav{background:#142e40;color:white;padding:12px 24px;display:flex;align-items:center;gap:12px;justify-content:space-between}nav a{color:white}button{font:inherit;border:1px solid #9badb9;border-radius:5px;padding:9px 15px;cursor:pointer;background:white;color:#142e40}main{max-width:870px;margin:24px auto;background:white;padding:36px 44px;border:1px solid #d9e0e5;border-radius:10px}h1{font-size:28px;line-height:1.2;margin:0 0 14px}h2{font-size:19px;color:#17465e;line-height:1.25;margin:25px 0 10px}p{margin:10px 0;overflow-wrap:anywhere}li{margin:10px 0}strong{color:#142e40}table{border-collapse:collapse;table-layout:fixed;width:100%;margin:14px 0;font-size:12px;line-height:1.4}th,td{border:1px solid #cbd5dc;padding:8px;text-align:left;vertical-align:top;overflow-wrap:anywhere}th{background:#eaf0f4}.cols-2 th:first-child{width:30%}.cols-3 th:first-child{width:40%}.cols-3 th:nth-child(2){width:21%}tr:nth-child(even){background:#fafbfc}.feedback-form{border-top:2px solid #b9975b;margin-top:28px}.feedback-form label{display:block;font-weight:700;font-size:13px;margin:14px 0 5px}textarea{width:100%;min-height:76px;padding:10px;font:inherit;border:1px solid #9badb9;border-radius:5px}.feedback-form button{margin-top:16px;background:#142e40;color:white}h2{scroll-margin-top:15px}
@page{size:A4;margin:17mm 16mm 18mm}@media print{body{background:white;font-size:10.5pt;line-height:1.35}nav,.feedback-form{display:none}main{border:0;border-radius:0;margin:0;padding:0;max-width:none}h1{font-size:21pt}h2{font-size:13pt;margin:17px 0 6px;break-after:avoid}p{margin:6px 0;orphans:3;widows:3}table{font-size:9pt;line-height:1.3;margin:9px 0}th,td{padding:6px}thead{display:table-header-group}tr{break-inside:avoid}li{margin:6px 0;orphans:3;widows:3}a{color:inherit}}
@media(max-width:600px){main{margin:10px;padding:20px 16px}h1{font-size:24px}table{font-size:11px}td,th{padding:5px}nav{padding:12px;font-size:12px}}
</style><nav><a href="#feedback">Go to feedback</a><button id="print" type="button">Print / Save PDF</button></nav><main>${render(source)}<section class="feedback-form" aria-label="Type your feedback"><h2 id="feedback">Type your feedback here</h2><p>Download your answers before closing. Nothing is sent or saved automatically.</p>${questions.map((q, n) => `<label for="answer-${n}">${escape(q)}</label><textarea id="answer-${n}" data-question="${escape(q)}"></textarea>`).join("")}<button id="download" type="button">Download feedback</button><p id="feedback-status" role="status"></p></section></main><script>
document.getElementById('print').addEventListener('click',()=>window.print());
document.getElementById('download').addEventListener('click',()=>{
 const answers=Array.from(document.querySelectorAll('[data-question]')).map(el=>el.dataset.question+'\\n'+(el.value.trim()||'Not answered')).join('\\n\\n');
 const blob=new Blob(['TPA LEDGER - FIRST FEEDBACK\\nGuide 3.0, Association and Study Circle onboarding\\n\\n'+answers],{type:'text/plain;charset=utf-8'});
 const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='TPA-Ledger-Feedback.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 document.getElementById('feedback-status').textContent='Feedback downloaded. Return the file through your agreed channel.';
});</script></html>`;
const file = resolve(output, "TPA-Finance-Client-Onboarding-v3.html");
await writeFile(file, html);
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  await page.goto(pathToFileURL(file).href);
  await page.pdf({
    path: resolve(output, "TPA-Finance-Client-Onboarding-v3.pdf"),
    printBackground: true,
    preferCSSPageSize: true,
    displayHeaderFooter: true,
    headerTemplate: "<span></span>",
    footerTemplate:
      '<div style="font:9px Arial;width:100%;text-align:center;color:#607080">TPA Finance - client onboarding and feedback <span class="pageNumber"></span> / <span class="totalPages"></span></div>',
  });
  await page.locator("#answer-0").fill("Synthetic document review");
  const event = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Download feedback", exact: true })
    .click();
  const download = await event;
  await download.saveAs(resolve(output, "..", "feedback-export-test.txt"));
  const saved = await readFile(
    resolve(output, "..", "feedback-export-test.txt"),
    "utf8",
  );
  if (
    !saved.includes("Synthetic document review") ||
    !saved.includes("\n\n") ||
    saved.includes("\\n")
  )
    throw Error("Feedback export is malformed");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(pathToFileURL(file).href);
  if (
    !(await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ))
  )
    throw Error("Guide overflows the phone viewport");
  console.log("Guide PDF, mobile HTML and offline feedback download: PASS");
} finally {
  await browser.close();
}
