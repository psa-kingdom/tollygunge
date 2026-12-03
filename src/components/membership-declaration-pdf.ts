export type DeclarationRow = { label: string; value: string };

async function asset(path: string) {
  const response = await fetch("/design/" + path);
  if (!response.ok) throw Error("Declaration asset unavailable.");
  return new Uint8Array(await response.arrayBuffer());
}

export async function membershipDeclarationPdf(rows: DeclarationRow[]) {
  const [{ jsPDF }, logo, bodyFont, titleFont] = await Promise.all([
    import("jspdf"),
    asset("tpa-declaration-logo.png"),
    asset("fonts/jakarta-declaration.ttf"),
    asset("fonts/cormorant-declaration.ttf"),
  ]);
  const pdf = new jsPDF({ compress: true, putOnlyUsedFonts: true });
  for (const [name, font] of [["Jakarta", bodyFont], ["Cormorant", titleFont]] as const) {
    const filename = name + ".ttf";
    pdf.addFileToVFS(filename, Array.from(font, byte => String.fromCharCode(byte)).join(""));
    pdf.addFont(filename, name, "normal");
  }
  pdf.setProperties({ title: "TPA membership declaration", author: "Tollygunge Professional Association" });
  const ink = "#112c41";
  const gold = "#e4b65c";
  const line = "#c6d2de";
  const left = 16;
  const right = 194;
  const divider = 70;
  const width = right - left;
  let y = 0;

  function letterhead() {
    pdf.addImage(logo, "PNG", left, 14, 23, 23, "TPA");
    pdf.setTextColor(ink).setFont("Cormorant").setFontSize(16);
    pdf.text("Tollygunge Professional Association", 44, 20);
    pdf.setFont("Jakarta").setFontSize(8.5);
    pdf.text("Diamond South City, 58, M. G. Road, Tower 3, Flat No. 14A", 44, 26);
    pdf.text("Tollygunge, Kolkata 700 041", 44, 31);
    pdf.text("tollygungeprofessionalassociation@gmail.com", 44, 36);
    pdf.setDrawColor(gold).setLineWidth(0.8).line(left, 42, right, 42);
    pdf.setFont("Cormorant").setFontSize(21).text("Membership declaration", left, 55);
    y = 63;
  }

  function tableHeading() {
    pdf.setFillColor(ink).rect(left, y, width, 9, "F");
    pdf.setTextColor("#ffffff").setFont("Jakarta").setFontSize(9);
    pdf.text("Field", left + 4, y + 6);
    pdf.text("Application details", divider + 4, y + 6);
    y += 9;
  }

  letterhead();
  tableHeading();
  rows.forEach(({ label, value }, index) => {
    pdf.setFont("Jakarta").setFontSize(9);
    const labels: string[] = pdf.splitTextToSize(label, divider - left - 8);
    const values: string[] = pdf.splitTextToSize(value, right - divider - 8);
    const count = Math.max(labels.length, values.length);
    let offset = 0;
    while (offset < count) {
      if (y + 12 > 274) {
        pdf.addPage();
        letterhead();
        tableHeading();
      }
      const visible = Math.min(count - offset, Math.floor((274 - y - 5) / 4.5));
      const height = 5 + 4.5 * visible;
      pdf.setFillColor(index % 2 === 0 ? "#f1f5f9" : "#ffffff");
      pdf.setDrawColor(line).setLineWidth(0.2).rect(left, y, width, height, "FD");
      pdf.line(divider, y, divider, y + height);
      pdf.setTextColor(ink);
      labels.slice(offset, offset + visible).forEach((entry, i) => pdf.text(entry, left + 4, y + 5 + i * 4.5));
      values.slice(offset, offset + visible).forEach((entry, i) => pdf.text(entry, divider + 4, y + 5 + i * 4.5));
      y += height;
      offset += visible;
    }
  });

  if (y + 60 > 274) {
    pdf.addPage();
    letterhead();
  }
  pdf.setTextColor(ink).setFont("Cormorant").setFontSize(16).text("Applicant declaration", left, y + 11);
  pdf.setFont("Jakarta").setFontSize(10);
  pdf.text(pdf.splitTextToSize("I confirm that the information in this membership application is true and correct. I submit this declaration for review by the Tollygunge Professional Association.", width), left, y + 18);
  pdf.setDrawColor(line).setLineWidth(0.35);
  pdf.line(left, y + 43, left + 80, y + 43);
  pdf.line(left + 90, y + 43, left + 124, y + 43);
  pdf.line(left + 134, y + 43, right, y + 43);
  pdf.setFontSize(8.5);
  pdf.text("Applicant signature", left, y + 49);
  pdf.text("Date", left + 90, y + 49);
  pdf.text("Place", left + 134, y + 49);

  const pages = pdf.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    pdf.setPage(page);
    pdf.setTextColor(ink).setFont("Jakarta").setFontSize(8);
    pdf.text(page + " / " + pages, right, 286, { align: "right" });
  }
  return pdf;
}
