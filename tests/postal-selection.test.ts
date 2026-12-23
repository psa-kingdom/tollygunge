import test from "node:test";
import assert from "node:assert/strict";
import { emptyAddress, addressComplete } from "../src/domain/address";
import { fillPostalLocation } from "../src/domain/postal-selection";
const address = { ...emptyAddress, line1: "Example building", line2: "Floor 2", landmark: "Near the park", postalCode: "700001" };
const choices = { cities: ["Kolkata"], localities: [{ pin: "700001", state: "West Bengal", district: "Kolkata", locality: "Kolkata GPO" }] };
test("PIN fills reviewed city and hierarchy without changing address lines or landmark", () => {
  const result = fillPostalLocation(address, "700001", choices);
  assert.equal(result.city, "Kolkata"); assert.equal(result.state, "West Bengal"); assert.equal(result.district, "Kolkata"); assert.equal(result.postalLocality, "Kolkata GPO");
  assert.equal(result.line1, address.line1); assert.equal(result.line2, "Floor 2"); assert.equal(result.landmark, "Near the park"); assert.equal(address.city, "");
});
test("manual city is retained and postal locality is not misrepresented as a city", () => {
  assert.equal(fillPostalLocation({ ...address, city: "User-entered city" }, "700001", choices).city, "User-entered city");
  const result = fillPostalLocation(address, "700001", { ...choices, cities: [] });
  assert.equal(result.city, ""); assert.ok(addressComplete(result));
});
test("ambiguous and missing references do not invent location details", () => {
  const result = fillPostalLocation(address, "700001", { cities: ["City one", "City two"], localities: [...choices.localities, { ...choices.localities[0], district: "Another district", locality: "Another post office" }] });
  assert.equal(result.state, "West Bengal"); assert.equal(result.district, ""); assert.equal(result.city, ""); assert.equal(result.postalLocality, "");
  assert.equal(fillPostalLocation(address, "700001", { cities: [], localities: [] }), address);
});
test("late PIN results cannot overwrite a new PIN or international address", () => {
  const moved = { ...address, country: "GB", postalCode: "SW1A 1AA", city: "London" };
  assert.equal(fillPostalLocation(moved, "700001", choices), moved);
  const newPin = { ...address, postalCode: "800001" };
  assert.equal(fillPostalLocation(newPin, "700001", choices), newPin);
});
