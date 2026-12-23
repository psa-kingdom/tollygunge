import test from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { participantMatches } from "../src/domain/participant-search";
import { eventSheetContext, eventSheetData } from "../src/domain/event-sheet-context";
import { importCells } from "../src/domain/onboarding-import";
import { publicProfilePatch } from "../src/domain/publishing";
import { emptyPerson, personBody } from "../src/domain/people";
import { istInput, istInstant } from "../src/domain/event-flow";
import type { RosterRow } from "../src/domain/event-roster";

const row: RosterRow = { id: "synthetic", name: "Prem Suman", email: "prem@example.invalid", number: "001234", phone: "", organisation: "Example", plan: "annual", registrationStatus: "registered", attendance: "Not recorded", source: "imported" };
test("participant search combines phrases, fields and exclusions without treating unpaid as paid", () => {
  assert.ok(participantMatches(row, 'name:"Prem Suman" number:001 payment:paid -status:cancelled', "Paid"));
  assert.ok(!participantMatches(row, 'payment:paid', "Unpaid"));
  assert.ok(!participantMatches(row, '-name:prem', "Paid"));
  assert.ok(participantMatches(row, 'example.invalid membership:annual', "Paid"));
});
test("public profile placements preserve roles, order and private-field isolation", () => {
  const profile = { ...emptyPerson, name: "Synthetic", email: "private@example.invalid", assignments: [{groupId:"00000000-0000-4000-8000-000000000001",role:"President",term:"",order:1}] };
  const patch = publicProfilePatch(profile);
  assert.deepEqual(personBody({...emptyPerson,...patch}).assignments, profile.assignments);
  assert.ok(!("email" in patch));
});
test("event exports retain context, identifiers, physical row numbers and re-import compatibility", async () => {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Registrations");
  sheet.addRow(eventSheetContext("event-one", "Example annual meet", "24 Dec 2026, 3:00 pm IST", "24 Dec 2026, 6:00 pm IST"));
  sheet.addRow(["Name","Email","Membership number"]);
  sheet.addRow([row.name,row.email,row.number]);
  const bytes = new Uint8Array(await book.xlsx.writeBuffer());
  const cells = await importCells(bytes,"event.xlsx", { eventSheet: true });
  const data = eventSheetData(cells, "event-one");
  assert.deepEqual(data[0], ["Name","Email","Membership number"]);
  assert.equal(data[1][2], "001234");
  assert.equal(data.sourceRows?.[1], 3);
  assert.throws(() => eventSheetData(cells,"different-event"), /different event/);
  assert.equal(eventSheetData(data,"event-one"), data);
});
test("event spreadsheet context does not bypass formula rejection", async () => {
  const book = new ExcelJS.Workbook(); const sheet = book.addWorksheet("Registrations");
  sheet.addRow(eventSheetContext("event-one","Example","IST","IST"));
  sheet.addRow(["Name","Email"]); sheet.addRow([{formula:'"unsafe"'},row.email]);
  await assert.rejects(importCells(new Uint8Array(await book.xlsx.writeBuffer()),"event.xlsx",{eventSheet:true}), /Formula/);
});
test("event context permits 1,000 records while keeping the original data-row limit", async () => {
  const book = new ExcelJS.Workbook(); const sheet = book.addWorksheet("Registrations");
  sheet.addRow(eventSheetContext("event-one","Example","IST","IST"));
  sheet.addRow(["Name","Email"]);
  for (let i = 0; i < 1000; i++) sheet.addRow([`Person ${i}`, `person${i}@example.invalid`]);
  const cells = await importCells(new Uint8Array(await book.xlsx.writeBuffer()),"event.xlsx",{eventSheet:true});
  assert.equal(eventSheetData(cells,"event-one").length,1001);
  assert.throws(() => eventSheetData(Array.from({length:1002},()=>["Name"]),"event-one"),/1,000/);
});
test("IST boundary converts midnight, noon and afternoon without browser timezone dependence", () => {
  for (const clock of ["00:00","12:00","15:30","23:59"]) {
    const local = `2026-12-24T${clock}`;
    assert.equal(istInput(istInstant(local)!), local);
  }
});
