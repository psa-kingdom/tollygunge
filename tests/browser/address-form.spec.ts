import { test, expect, type Page } from "@playwright/test";
import { build } from "esbuild";
let bundle: string;
test.beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {AddressForm} from './src/components/address-form';import {emptyAddress} from './src/domain/address';function Fixture(){const[value,setValue]=useState(emptyAddress);return <><h2>Addresses</h2><AddressForm title="Correspondence address" privacyHelp={false} value={value} onChange={setValue}/><output data-testid="value">{JSON.stringify(value)}</output></>}createRoot(document.getElementById('root')).render(<Fixture/>);`, resolveDir: process.cwd(), loader: "tsx" }, bundle: true, write: false, platform: "browser", jsx: "automatic", define: { "process.env.NODE_ENV": '"production"' } })).outputFiles[0].text;
});
const locality = { pin: "700001", state: "West Bengal", district: "Kolkata", locality: "Kolkata GPO" };
async function fixture(page: Page, options: { ambiguous?: boolean; delay?: number; unavailable?: boolean } = {}) {
  let unavailable = !!options.unavailable;
  await page.route("http://address.test/**", route => route.fulfill({ contentType: "text/html", body: '<html><body><div id="root"></div></body></html>' }));
  await page.route("**/api/member/locations?**", async route => {
    const pin = new URL(route.request().url()).searchParams.get("pin");
    if (pin && options.delay) await new Promise(resolve => setTimeout(resolve, options.delay));
    if (unavailable) return route.fulfill({ status: 503, json: { error: "Postal lookup unavailable" } }).catch(() => {});
    await route.fulfill({ json: { states: ["West Bengal"], districts: pin ? ["Kolkata"] : [], cities: pin && !options.ambiguous ? ["Kolkata"] : [], localities: pin ? options.ambiguous ? [locality, { ...locality, locality: "Another postal locality" }] : [locality] : [] } }).catch(() => {});
  });
  await page.goto("http://address.test/"); await page.addScriptTag({ content: bundle });
  return { recover: () => { unavailable = false; }, region: page.getByRole("region", { name: "Correspondence address", exact: true }) };
}
test("concise address labels and a PIN fill reviewed city without requiring Line 2 or Landmark", async ({ page }) => {
  const { region } = await fixture(page);
  await expect(page.getByRole("heading", { name: "Addresses", exact: true })).toHaveCount(1);
  await expect(region.getByRole("heading", { name: "Correspondence", exact: true })).toBeVisible();
  await expect(region.getByRole("heading", { name: "Address", exact: true })).toHaveCount(0);
  await region.getByLabel("Line 1", { exact: true }).fill("Synthetic building"); await region.getByLabel("Line 2", { exact: true }).fill("Floor 2"); await region.getByLabel("Landmark", { exact: true }).fill("Near the park");
  await region.getByLabel("PIN", { exact: true }).fill("700001");
  await expect(region.getByLabel("City", { exact: true })).toHaveValue("Kolkata");
  await expect(region.getByRole("combobox", { name: "State / Union Territory", exact: true })).toHaveValue("West Bengal");
  await expect(region.getByRole("combobox", { name: "District", exact: true })).toHaveValue("Kolkata");
  await expect(region.getByLabel("Line 2", { exact: true })).toHaveValue("Floor 2");
  await expect(region.getByLabel("Landmark", { exact: true })).not.toHaveAttribute("required");
  expect(JSON.parse(await page.getByTestId("value").innerText()).postalLocality).toBe("Kolkata GPO");
});
test("ambiguous PIN keeps city editable and asks for a locality instead of guessing", async ({ page }) => {
  const { region } = await fixture(page, { ambiguous: true }); await region.getByLabel("PIN", { exact: true }).fill("700001");
  await expect(region.getByRole("combobox", { name: "District", exact: true })).toHaveValue("Kolkata"); await expect(region.getByLabel("City", { exact: true })).toHaveValue("");
  await region.getByRole("combobox", { name: "Postal locality", exact: true }).selectOption("Another postal locality");
  expect(JSON.parse(await page.getByTestId("value").innerText()).postalLocality).toBe("Another postal locality");
  await region.getByLabel("City", { exact: true }).fill("User-entered city"); await expect(region.getByLabel("City", { exact: true })).toHaveValue("User-entered city");
});
test("PIN retries work and late responses cannot overwrite international edits", async ({ page }) => {
  const { region, recover } = await fixture(page, { unavailable: true, delay: 400 });
  await expect(region.getByRole("alert").first()).toContainText("Postal lookup unavailable"); recover(); await region.getByRole("button", { name: "Retry location lookup" }).click();
  await region.getByLabel("Line 1", { exact: true }).fill("Kept while lookup runs");
  await region.getByLabel("PIN", { exact: true }).fill("700001");
  await region.getByRole("combobox", { name: "Country", exact: true }).selectOption("GB"); await region.getByLabel("City", { exact: true }).fill("London"); await region.getByLabel("Postal code", { exact: true }).fill("SW1A 1AA");
  await page.waitForTimeout(650); await expect(region.getByLabel("City", { exact: true })).toHaveValue("London"); await expect(region.getByRole("combobox", { name: "Country", exact: true })).toHaveValue("GB"); await expect(region.getByLabel("Line 1", { exact: true })).toHaveValue("Kept while lookup runs");
});
