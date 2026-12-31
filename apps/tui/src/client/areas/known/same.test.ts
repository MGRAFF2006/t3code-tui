import { expect, it } from "vite-plus/test";
import { sameMachine, whyOutOfReach } from "./same.ts";

const OLD = "id-before";
const NEW = "id-now";
/** Somebody chose homelab-dev, which had the id OLD. Another id answers behind the host `lab` of `ssh`. */
const found = (label: string, more: Partial<Parameters<typeof sameMachine>[0]> = {}) =>
  sameMachine({
    expected: OLD,
    name: "homelab-dev",
    host: "lab",
    answer: { environmentId: NEW, label },
    seen: {},
    renewed: {},
    ...more,
  });

it("takes what answers behind the host where this client found the machine before, whatever it is called now", () => {
  expect(found("homelab-dev", { seen: { lab: OLD } })).toBe("same");
  expect(found("box-1", { seen: { lab: OLD } })).toBe("same");
});

it("asks when only the name is the same, because another machine can be called that too", () => {
  expect(found("homelab-dev")).toBe("ask");
  expect(found("Homelab-Dev")).toBe("ask");
  // Another host led to the machine, or this one to another machine.
  expect(found("homelab-dev", { seen: { other: OLD, lab: "a third one" } })).toBe("ask");
});

it("refuses a machine with another name behind a host that never led to the one that was chosen", () => {
  expect(found("dojo")).toBe("other");
  expect(found("dojo", { seen: { other: OLD } })).toBe("other");
});

it("does not ask again after a yes, and only for the machine the yes was about", () => {
  expect(found("homelab-dev", { renewed: { [OLD]: NEW } })).toBe("same");
  expect(found("homelab-dev", { renewed: { [OLD]: "a third one" } })).toBe("ask");
});

it("needs no rule for the same id, or when nothing was known but the host", () => {
  expect(found("dojo", { answer: { environmentId: OLD, label: "dojo" } })).toBe("same");
  expect(found("dojo", { expected: null })).toBe("same");
});

it("says of a link that leads to a machine from before that it has to be made again", () => {
  const why = (answered: Parameters<typeof whyOutOfReach>[0]["answered"], hasSsh = true) =>
    whyOutOfReach({ through: "laptop", name: "homelab-dev", environmentId: OLD, answered, hasSsh });
  const anew = { environmentId: NEW, label: "homelab-dev" };
  expect(why([null, anew])).toBe(
    "homelab-dev was set up anew, so the link that laptop has to it no longer works. Connect it over SSH, or link the two again on laptop.",
  );
  expect(why([anew], false)).toContain("Connect it by a link from homelab-dev, or link the two");
  expect(why([{ environmentId: NEW, label: "dojo" }])).toMatch(
    /^At the address of homelab-dev is dojo now/u,
  );
  // It is off, or only the laptop does not reach it. Then waiting can help.
  const away = "laptop does not reach homelab-dev now.";
  expect(why([])).toBe(away);
  expect(why([null])).toBe(away);
  expect(why([anew, { environmentId: OLD, label: "homelab-dev" }])).toBe(away);
});
