import type { StructuredAddress } from "./address";

export type PostalChoices = {
  cities: string[];
  localities: { pin: string; state: string; district: string; locality: string }[];
};

/** Fill only unambiguous reference data; preserve text entered during the lookup. */
export function fillPostalLocation(address: StructuredAddress, requestedPin: string, choices: PostalChoices): StructuredAddress {
  if (address.country !== "IN" || address.postalCode !== requestedPin) return address;
  const unique = (values: string[]) => [...new Set(values.filter(Boolean))];
  const rows = choices.localities.filter(row => row.pin === requestedPin);
  const states = unique(rows.map(row => row.state));
  if (states.length !== 1) return address;
  const districts = unique(rows.map(row => row.district));
  const cities = unique(choices.cities);
  const localities = unique(rows.map(row => row.locality));
  return { ...address, state: states[0], district: districts.length === 1 ? districts[0] : "",
    city: address.city || (cities.length === 1 ? cities[0] : ""),
    postalLocality: address.postalLocality || (localities.length === 1 ? localities[0] : "") };
}
