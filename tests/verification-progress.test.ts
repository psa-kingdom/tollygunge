import test from "node:test";
import assert from "node:assert/strict";
import { initialFields, verificationAnswer, verificationAnswerFields, verificationProgress } from "../src/domain/verification";

test("new profiles start at zero and link missing items to their form steps", () => {
  const progress = verificationProgress(initialFields, {}, "Professional", false);
  assert.equal(progress.total, 8);
  assert.equal(progress.completed, 0);
  assert.equal(progress.percent, 0);
  assert.equal(progress.remaining[0].href, "/member/application?step=0");
  assert.equal(progress.remaining.find(item => item.id === "email")?.href, "/member#verification-email-action");
  assert.equal(verificationProgress(initialFields, { fullName: "Synthetic member" }, "Professional", true).percent, 25);
});

test("completion includes conditional registration and selected-address requirements when correspondence is enabled", () => {
  const fields = initialFields.map(field => field.id === "correspondenceAddress" ? { ...field, visible: true, required: true } : field.id === "registration" ? { ...field, visible: true, regulated: true } : field);
  const answers: Record<string, string> = Object.fromEntries(initialFields.filter(f => f.required).map(f => [f.id, f.type === "checkbox" ? "true" : "Synthetic value"]));
  answers.correspondenceAddress = "Office";
  let progress = verificationProgress(fields, answers, "Professional", true);
  assert.equal(progress.total, 10);
  assert.equal(progress.remaining.length, 1);
  assert.equal(progress.remaining[0].id, "selected-address");
  assert.equal(progress.remaining[0].href, "/member/application?step=1");
  answers.officeAddress = "Synthetic office address";
  assert.equal(verificationProgress(fields, answers, "Professional", true).percent, 100);
  answers.professionalBody = "CA";
  progress = verificationProgress(fields, answers, "Professional", true);
  assert.equal(progress.total, 11);
  assert.equal(progress.remaining[0].id, "registration");
  answers.registration = "SYNTHETIC-123";
  assert.equal(verificationProgress(fields, answers, "Professional", true).percent, 100);
});

test("progress follows published field configuration rather than a hard-coded ten", () => {
  const fields = initialFields.map(f => f.id === "qualification" ? { ...f, required: false } : f);
  assert.equal(verificationProgress(fields, {}, "Professional", false).total, 7);
  assert.equal(verificationProgress(fields, {}, "Professional", false).remaining.some(item => item.id === "qualification"), false);
});

test("hidden correspondence preferences do not require an old selected address", () => {
  const progress = verificationProgress(initialFields, { correspondenceAddress: "Office" }, "Professional", true);
  assert.ok(!progress.remaining.some(item => item.id === "selected-address" || item.id === "correspondenceAddress"));
});


test("answer summaries retain optional and archived answers and omit duplicate address storage", () => {
  const policy = initialFields.filter(field => field.id !== "fax");
  const details = {
    fax: "5550123",
    archivedReference: "Reference supplied by applicant",
    officeAddress: "Kolkata",
    officeAddressStructured: '{"city":"Kolkata"}',
    contributions: '["Research","Journal articles"]',
    interests: "[]",
    place: "Kolkata",
    declaration: "true",
    oldCertificate: "document-id",
  };
  const answers = Object.fromEntries(verificationAnswerFields(policy, details, ["document-id"])
    .map(field => [field.label, verificationAnswer(field, details[field.id as keyof typeof details])])
    .filter(([, value]) => value));
  assert.deepEqual(answers, {
    "Office address": "Kolkata",
    "Contribution activities": "Research, Journal articles",
    "I confirm these details are truthful and submit them for TPA profile review.": "Confirmed",
    Place: "Kolkata",
    Fax: "5550123",
    "Archived Reference": "Reference supplied by applicant",
    "Old Certificate": "Document submitted",
  });
});
