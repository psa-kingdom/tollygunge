import test from "node:test";
import assert from "node:assert/strict";
import { orderedProfileGroups } from "../src/domain/people-placement";

test("page group order spans placement sections and preserves independent person order", () => {
  const person = (id: string, name: string, groupName: string, section: number, groupOrder: number, order = 0) => ({
    id, published: { name, groupName, section, groupOrder, order, page: "governance" },
  });
  const entries = [
    person("one:executive", "Committee member", "Executive Committee", 0, 2),
    person("two:office", "Prem", "Office Bearers", 0, 0, 2),
    person("three:office", "Singh", "Office Bearers", 0, 0, 1),
    person("four:sub", "Subcommittee member", "Sub-Committees", 1, 1),
    { ...person("five:founding", "Founder", "Founding Members", 2, 0), published: { ...person("five:founding", "Founder", "Founding Members", 2, 0).published, page: "about" } },
  ];
  const before = JSON.stringify(entries);
  const groups = orderedProfileGroups("governance", entries);
  assert.deepEqual(groups.map(group => group.title), ["Office Bearers", "Sub-Committees", "Executive Committee"]);
  assert.deepEqual(groups[0].entries.map(person => person.published.name), ["Singh", "Prem"]);
  assert.equal(JSON.stringify(entries), before);
  assert.deepEqual(orderedProfileGroups("about", entries).map(group => group.title), ["Founding Members"]);
});

test("subgroups stay beside their parent and duplicate group names remain separate", () => {
  const entry = (id: string, subgroupOrder: number, parentName?: string) => ({ id, published: {
    page: "governance", section: 0, groupName: "Committee", groupOrder: 0, subgroupOrder, parentName, order: 0, name: id,
  } });
  const groups = orderedProfileGroups("governance", [entry("one:child", 1, "Committee"), entry("two:root", -1)]);
  assert.deepEqual(groups.map(group => group.title), ["Committee", "Committee / Committee"]);
});
