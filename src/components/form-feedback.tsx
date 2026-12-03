"use client";

import { useEffect } from "react";

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
const fieldSelector = "input, select, textarea";
const requiredSelector = "input[required], select[required], textarea[required]";

function isField(target: EventTarget | null): target is Field {
  return target instanceof HTMLElement && target.matches(fieldSelector);
}

export function FormFeedback() {
  useEffect(() => {
    let feedbackId = 0;
    const errors = new Map<Field, HTMLElement>();
    const marked = new Map<Field, { text: Text; accessibleName?: string }>();

    function clear(field: Field) {
      const error = errors.get(field);
      if (!error) return;
      error.remove();
      const descriptions = (field.getAttribute("aria-describedby") || "").split(/\s+/).filter(id => id && id !== error.id);
      if (descriptions.length) field.setAttribute("aria-describedby", descriptions.join(" "));
      else field.removeAttribute("aria-describedby");
      field.removeAttribute("data-missing-value");
      errors.delete(field);
    }

    function show(field: Field) {
      if (!field.validity.valueMissing) {
        clear(field);
        return;
      }
      if (errors.has(field) || field.getAttribute("aria-invalid") === "true") return;
      if (field instanceof HTMLInputElement && field.type === "radio" &&
          Array.from(errors.keys()).some(other => other instanceof HTMLInputElement &&
            other.type === "radio" && other.form === field.form && other.name === field.name)) return;
      const error = document.createElement("small");
      error.className = "field-error native-field-error";
      error.id = "required-feedback-" + ++feedbackId;
      error.setAttribute("role", "alert");
      error.textContent = field.validationMessage;
      field.after(error);
      field.setAttribute("aria-describedby", [field.getAttribute("aria-describedby"), error.id].filter(Boolean).join(" "));
      field.setAttribute("data-missing-value", "");
      errors.set(field, error);
    }

    function markRequiredFields() {
      for (const field of errors.keys()) {
        if (!field.isConnected || !field.validity.valueMissing || field.getAttribute("aria-invalid") === "true") clear(field);
      }
      for (const [field, marker] of marked) {
        if (field.isConnected && field.required) continue;
        marker.text.data = marker.text.data.replace(/ \*$/, "");
        if (marker.accessibleName && field.getAttribute("aria-label") === marker.accessibleName) field.removeAttribute("aria-label");
        marked.delete(field);
      }
      for (const field of document.querySelectorAll<Field>(requiredSelector)) {
        const label = field.labels?.[0];
        if (!label || label.textContent?.includes("*")) continue;
        const text = [...label.childNodes].find(node => node instanceof Text && node.data.trim()) ??
          [...(label.querySelector("span")?.childNodes ?? [])].find(node => node instanceof Text && node.data.trim());
        if (!(text instanceof Text)) continue;
        const accessibleName = !field.hasAttribute("aria-label") && !field.hasAttribute("aria-labelledby")
          ? label.innerText.trim() : undefined;
        if (accessibleName) field.setAttribute("aria-label", accessibleName);
        text.data = text.data.trimEnd() + " *";
        marked.set(field, { text, accessibleName: accessibleName || marked.get(field)?.accessibleName });
      }
    }

    function onInvalid(event: Event) {
      if (isField(event.target)) show(event.target);
    }

    function onEdit(event: Event) {
      if (isField(event.target)) markRequiredFields();
    }

    const observer = new MutationObserver(markRequiredFields);
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["required", "aria-invalid", "disabled"] });
    markRequiredFields();
    document.addEventListener("invalid", onInvalid, true);
    document.addEventListener("input", onEdit);
    document.addEventListener("change", onEdit);

    return () => {
      observer.disconnect();
      document.removeEventListener("invalid", onInvalid, true);
      document.removeEventListener("input", onEdit);
      document.removeEventListener("change", onEdit);
      for (const field of errors.keys()) clear(field);
      for (const [field, marker] of marked) {
        marker.text.data = marker.text.data.replace(/ \*$/, "");
        if (marker.accessibleName && field.getAttribute("aria-label") === marker.accessibleName) field.removeAttribute("aria-label");
      }
    };
  }, []);
  return null;
}
