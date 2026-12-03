import { addressKeys, addressComplete, parseAddress, normalizeAddresses } from "./address";
import { mobile, prefix, clean } from "./member-foundation";
export type VerificationField = {
  id: string;
  label: string;
  type:
    | "text"
    | "multiline"
    | "date"
    | "number"
    | "select"
    | "multiselect"
    | "checkbox"
    | "document";
  step: number;
  required: boolean;
  visible: boolean;
  categories: string[];
  options?: string[];
  help?: string;
  maxLength?: number;
  regulated?: boolean;
  documentKind?: string;
};
export const verificationSteps = [
  "Membership & professional details",
  "Personal details",
  "Contact & preferences",
  "Evidence",
  "Review & declaration",
];
// Keep legacy policy/draft step IDs compatible while presenting three member steps.
// Old contact links open personal details; old evidence links open membership details.
export const memberApplicationSteps = [
  { step: 1, label: "Personal details, contact & preferences" },
  { step: 0, label: "Membership & professional details" },
  { step: 4, label: "Review & declaration" },
];
export function memberApplicationStep(step: number) { return step === 2 ? 1 : step === 3 ? 0 : step; }
export function memberApplicationFieldStep(field: Pick<VerificationField, "id" | "step">) {
  return field.id === "photograph" ? 1 : ["contributions", "contributionsOther", "interests", "interestsOther"].includes(field.id)
    ? 0 : memberApplicationStep(field.step);
}
export function adjacentApplicationStep(step: number, direction: -1 | 1) {
  const index = memberApplicationSteps.findIndex(item => item.step === memberApplicationStep(step));
  return memberApplicationSteps[Math.max(0, Math.min(memberApplicationSteps.length - 1, index + direction))].step;
}
const field = (
  id: string,
  label: string,
  step: number,
  required = false,
  type: VerificationField["type"] = "text",
  options?: string[],
): VerificationField => ({
  id,
  label,
  step,
  required,
  type,
  visible: !/^(proposer|seconder)/.test(id) && !["correspondenceAddress", "deliveryPreference"].includes(id),
  categories: ["Professional"],
  options,
  maxLength:
    id === "fullName"
      ? 120
      : ["organization", "fatherName", "spouseName", "signature"].includes(id)
        ? 200
        : ["phone", "officePhone", "residencePhone", "fax"].includes(id)
          ? 32
          : 1000,
});
export const initialFields: VerificationField[] = [
  field("qualification", "Qualification", 0, true),
  field("professionalStatus", "Professional status", 0, true, "select", [
    "In Practice",
    "In Service",
    "In Business",
    "Other",
  ]),
  field("organization", "Organisation", 0),
  { ...field("membershipNumber", "Membership No.", 0), maxLength: 80 },
  { ...field("designation", "Designation", 0), maxLength: 120 },
  { ...field("professionalBody", "Professional body", 0, false, "select", [
    "None",
    "CA",
    "CS",
    "ICMAI",
    "Bar Council",
    "Other",
  ]), visible: false },
  {
    ...field("registration", "Professional registration number", 0),
    visible: false,
    regulated: false,
  },
  field("gender", "Gender", 1, false, "select", ["Male", "Female", "Transgender"]),
  field("fullName", "Full name", 1, true),
  field("fatherName", "Father’s name", 1),
  field("dateOfBirth", "Date of birth", 1, false, "date"),
  field("spouseName", "Spouse name", 1),
  field("bloodGroup", "Blood group (self)", 1),
  field("spouseBloodGroup", "Blood group (spouse)", 1),
  field("phone", "Mobile number", 2, true),
  field("officeAddress", "Office address", 2, false, "multiline"),
  field("residenceAddress", "Residence address", 2, false, "multiline"),
  field("correspondenceAddress", "Correspondence address", 2, false, "select", [
    "Office",
    "Residence",
  ]),
  field("officePhone", "Office phone", 2),
  field("residencePhone", "Residence phone", 2),
  { ...field("fax", "Fax", 2), visible: false, required: false },
  field("deliveryPreference", "Preferred delivery", 2, false, "select", [
    "Email",
    "Courier",
    "Both",
  ]),
  field("contributions", "Contribution activities", 2, false, "multiselect", [
    "Journal articles",
    "Faculty / speaker",
    "Research",
    "Fellowship",
    "Residential seminar",
    "Other",
  ]),
  field("contributionsOther", "Other contribution", 2),
  field("interests", "Professional interests", 2, false, "multiselect", [
    "Direct Taxes",
    "International Tax",
    "GST & Indirect Tax",
    "FEMA",
    "Corporate Laws",
    "Accounting, Audit & Assurances",
    "Information Technology",
    "Finance & Capital Markets",
    "Insolvency & Bankruptcy Code",
    "Commercial Laws",
    "Labour Laws",
    "SEBI",
    "Other",
  ]),
  field("interestsOther", "Other professional interest", 2),
  {
    ...field("photograph", "Recent photograph", 1, true, "document"),
    documentKind: "photograph",
  },
  {
    ...field("certificate", "Professional certificate", 3, false, "document"),
    categories: ["Professional"],
    documentKind: "certificate",
  },
  field("proposerName", "Proposer name", 3),
  field("proposerNumber", "Proposer membership number", 3),
  {
    ...field("proposerSignature", "Proposer signature", 3, false, "document"),
    documentKind: "supporting",
  },
  field("seconderName", "Seconder name", 3),
  field("seconderNumber", "Seconder membership number", 3),
  {
    ...field("seconderSignature", "Seconder signature", 3, false, "document"),
    documentKind: "supporting",
  },
  field(
    "declaration",
    "I confirm these details are truthful and submit them for TPA profile review.",
    4,
    true,
    "checkbox",
  ),
  { ...field("signatureDocument", "Applicant signature or signed form", 4, true, "document"), documentKind: "supporting" },
  field("place", "Place", 4),
];
export function applicable(f: VerificationField, category: string) {
  return f.visible && f.categories.includes(category);
}
export function validateFields(
  value: unknown,
  previous: VerificationField[] = initialFields,
): VerificationField[] {
  if (!Array.isArray(value) || value.length > 100 || value.length < 1)
    throw Error("Use 1–100 fields.");
  const ids = new Set<string>();
  return value.map((v) => {
    const f = v as VerificationField;
    if (
      !f ||
      !/^[a-z][a-zA-Z0-9_]{0,59}$/.test(f.id) ||
      ids.has(f.id) ||
      ![
        "text",
        "multiline",
        "date",
        "number",
        "select",
        "multiselect",
        "checkbox",
        "document",
      ].includes(f.type) ||
      !Number.isInteger(f.step) ||
      f.step < 0 ||
      f.step > 4 ||
      typeof f.label !== "string" ||
      !f.label.trim() ||
      f.label.length > 200 ||
      typeof f.visible !== "boolean" ||
      typeof f.required !== "boolean" ||
      !Array.isArray(f.categories) ||
      f.categories.some((c) => c !== "Professional") ||
      !f.categories.length ||
      (f.required && !f.visible)
    )
      throw Error("Check field configuration.");
    ids.add(f.id);
    const old = previous.find((x) => x.id === f.id);
    if (old && old.type !== f.type)
      throw Error("Create a new field identifier to change its type.");
    if (
      f.options &&
      (!Array.isArray(f.options) ||
        f.options.length > 50 ||
        f.options.some((x) => typeof x !== "string" || x.length > 200))
    )
      throw Error("Check field options.");
    if (["select", "multiselect"].includes(f.type) && !f.options?.length)
      throw Error("Choice fields need options.");
    if (
      f.maxLength !== undefined &&
      (!Number.isInteger(f.maxLength) || f.maxLength < 1 || f.maxLength > 5000)
    )
      throw Error("Use a character limit from 1 to 5,000.");
    if (
      f.type === "document" &&
      !["certificate", "photograph", "supporting"].includes(
        f.documentKind ?? "",
      )
    )
      throw Error("Choose a supported document kind.");
    return {
      ...f,
      label: f.label.trim(),
      help: typeof f.help === "string" ? f.help.slice(0, 500) : "",
    };
  });
}
export function validateAnswers(
  input: unknown,
  fields: VerificationField[],
  previous:Record<string,string>={},
): Record<string, string> {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw Error("Check form answers.");
  const result: Record<string, string> = {};
  for (const [id, v] of Object.entries(input)) {
    if (typeof v !== "string" || v.length > 5000)
      throw Error("Check answer length.");
    const f = fields.find((x) => x.id === id);
    if (!f) {
      result[id] = v;
      continue;
    }
    if(previous[id]===v) {result[id]=v;continue;}
    if (v.length > (f.maxLength ?? 1000))
      throw Error(`${f.label} is too long.`);
    if (
      v &&
      f.type === "date" &&
      (!/^\d{4}-\d{2}-\d{2}$/.test(v) ||
        new Date(v + "T00:00:00Z").toISOString().slice(0, 10) !== v)
    )
      throw Error(`Check ${f.label}.`);
    if (v && f.type === "number" && !Number.isFinite(Number(v)))
      throw Error(`Check ${f.label}.`);
    if (v && f.type === "select" && id !== "qualification" && !f.options?.includes(v))
      throw Error(`Check ${f.label}.`);
    if (v && f.type === "checkbox" && !["true", "false"].includes(v))
      throw Error(`Check ${f.label}.`);
    if (v && f.type === "multiselect") {
      const a = JSON.parse(v);
      if (!Array.isArray(a) || a.some((x) => !f.options?.includes(x)))
        throw Error(`Check ${f.label}.`);
      result[id] = JSON.stringify(a);
      continue;
    }
    result[id] = id === "phone" && v ? mobile(v) : id === "title" && v ? prefix(v) : ["fullName","organization"].includes(id) ? clean(v,id,id==="fullName"?120:200) : v;
  }
  return normalizeAddresses(result);
}
export const qualificationOptions = ["CA", "CMA", "CS", "Advocate", "Lawyer"];
export const otherQualification = "Other";

/** Keep answers reviewable if a later policy hides or removes their fields. */
export function verificationAnswerFields(
  fields: VerificationField[],
  details: Record<string, string>,
  documentIds: string[] = [],
) {
  const configured = new Set(fields.map(field => field.id));
  const structuredAddresses = new Set(addressKeys.map(key => key + "Structured"));
  const archived = Object.entries(details).flatMap(([id, value]) => {
    if (!value.trim() || configured.has(id) || structuredAddresses.has(id)) return [];
    const original = initialFields.find(field => field.id === id);
    if (original) return [original];
    const words = id.replace(/[_-]+/g, " ").replace(/([a-z0-9])([A-Z])/g, "$1 $2");
    return [field(id, words.charAt(0).toUpperCase() + words.slice(1), 0, false,
      documentIds.includes(value) ? "document" : "text")];
  });
  return [...fields, ...archived];
}

export function verificationAnswer(field: VerificationField, value = ""): string {
  if (!value.trim() || (field.id === "qualification" && value === otherQualification)) return "";
  if (field.type === "checkbox") return value === "true" ? "Confirmed" : "Not confirmed";
  if (field.type === "document") return "Document submitted";
  if (field.type === "multiselect") {
    try {
      const items: unknown = JSON.parse(value);
      if (Array.isArray(items)) return items.join(", ");
    } catch {
      // Older drafts may already hold a formatted answer.
    }
  }
  return value;
}

export function missingFields(
  fields: VerificationField[],
  answers: Record<string, string>,
  category: string,
  emailVerified: boolean,
) {
  const missing = fields
    .filter(
      (f) =>
        applicable(f, category) &&
        (f.required ||
          (f.regulated &&
            ["CA", "CS", "ICMAI", "Bar Council"].includes(
              answers.professionalBody,
            ))) &&
        (!answers[f.id]?.trim() ||
          (f.id === "qualification" && answers[f.id] === otherQualification) ||
          (f.type === "checkbox" && answers[f.id] !== "true") ||
          (f.type === "multiselect" && answers[f.id] === "[]")),
    )
    .map((f) => f.label);
  if(category!=="Professional") missing.push("Professional category required");
  if (!emailVerified) missing.push("Verify your account email");
  const correspondenceEnabled = fields.some(field => field.id === "correspondenceAddress" && applicable(field, category));
  if (correspondenceEnabled && (
    (answers.correspondenceAddress === "Office" &&
      !answers.officeAddress?.trim()) ||
    (answers.correspondenceAddress === "Residence" &&
      !answers.residenceAddress?.trim())
  ))
    missing.push("Selected correspondence address");
  for (const key of addressKeys) {
    if (correspondenceEnabled && answers[`${key}Structured`] && (answers.correspondenceAddress === (key === "officeAddress" ? "Office" : "Residence"))) {
      try { if (!addressComplete(parseAddress(answers[`${key}Structured`]))) missing.push("Complete selected correspondence address"); }
      catch { missing.push("Check selected correspondence address"); }
    }
  }
  return missing;
}

/** Completion of applicable required items; completion never grants approval. */
export function verificationProgress(fields: VerificationField[], answers: Record<string, string>, category: string, emailVerified: boolean, includeEmail = true) {
  const missing = missingFields(fields, answers, category, emailVerified);
  const tasks = fields.filter(f => applicable(f, category) && (f.required || (f.regulated && ["CA", "CS", "ICMAI", "Bar Council"].includes(answers.professionalBody)))).map(f => ({ id: f.id, label: f.label, step: memberApplicationFieldStep(f), complete: !missing.includes(f.label) }));
  if (category !== "Professional") tasks.push({ id: "category", label: "Professional category required", step: 0, complete: false });
  if (fields.some(field => field.id === "correspondenceAddress" && applicable(field, category)) && ["Office", "Residence"].includes(answers.correspondenceAddress)) tasks.push({ id: "selected-address", label: "Complete your selected correspondence address", step: 1, complete: !missing.some(label => ["Selected correspondence address", "Complete selected correspondence address", "Check selected correspondence address"].includes(label)) });
  if (includeEmail) tasks.push({ id: "email", label: "Verify your account email", step: -1, complete: emailVerified });
  const completed = tasks.filter(task => task.complete).length;
  const remaining = tasks.filter(task => !task.complete).map(({ id, label, step }) => ({ id, label, step, href: step < 0 ? "/member#verification-email-action" : `/member/application?step=${step}` }));
  return { total: tasks.length, completed, percent: tasks.length ? Math.round(completed / tasks.length * 100) : 100, remaining };
}

export function requirementUpdateNeeded(
  fields: VerificationField[],
  previous: VerificationField[],
  answers: Record<string, string>,
  category: string,
) {
  const newlyRequired = fields.filter((field) => {
    const old = previous.find((f) => f.id === field.id);
    return (
      (field.required || field.regulated) &&
      (!old ||
        !old.visible ||
        (!old.required && field.required) ||
        (!old.regulated && field.regulated) ||
        !old.categories.includes(category))
    );
  });
  return newlyRequired.some(f=>applicable(f,category)) && missingFields(newlyRequired, answers, category, true).length > 0;
}
