import { expect, it } from "vite-plus/test";
import { explained, reasonFor, pushWay } from "./account.ts";
import type { Forge, ForgeHost } from "./types.ts";

const host: ForgeHost = {
  host: "github.com",
  on: true,
  accounts: ["someone", "club"],
  broken: ["old"],
  chosen: "someone",
  active: "club",
  note: null,
  variable: null,
  rules: [
    { kind: "owner", name: "Judo-Club", account: "club" },
    { kind: "repository", name: "judo-club/site", account: "someone" },
    { kind: "repository", name: "judo-club/lost", account: "old" },
  ],
  takesRules: true,
  owners: [],
  repositories: [],
};
const forge = (more: Partial<ForgeHost> = {}, rest: Partial<Forge> = {}): Forge => ({
  kind: "github",
  name: "GitHub",
  state: "ready",
  line: "",
  detail: null,
  hosts: [{ ...host, ...more }],
  logins: [],
  token: { host: "github.com", command: "", needs: "" },
  app: null,
  ...rest,
});
const who = (one: Forge, repository = "judo-club/scoreboard", reaches: boolean | null = null) => {
  const { account, because } = reasonFor(one, { host: "github.com", repository }, reaches);
  return [because, account];
};

it("takes the narrowest account that is signed in", () => {
  expect(who(forge(), "judo-club/site")).toEqual(["repository", "someone"]);
  expect(who(forge(), "judo-club/scoreboard")).toEqual(["owner", "club"]);
  expect(who(forge(), "judo-club/lost")).toEqual(["owner", "club"]);
  expect(who(forge(), "someone/notes")).toEqual(["chosen", "someone"]);
  expect(who(forge({ chosen: "old" }), "someone/notes")).toEqual(["active", "club"]);
});

it("puts a token first, then an exception, T3's app, a variable, and the account of the host", () => {
  const app = {
    name: "T3 Code",
    host: "github.com",
    signedIn: true,
    overruled: false,
    installPage: "",
    managePage: "",
  };
  const token = {
    id: "github.com",
    label: "",
    explanation: null,
    example: null,
    now: { kind: "stored" as const },
  };
  const variable = { variable: "GH_TOKEN" };
  expect(who(forge(variable, { app, logins: [token] }))).toEqual(["token", null]);
  expect(who(forge(variable, { app }))).toEqual(["app", null]);
  expect(who(forge(variable, { app }), undefined, false)).toEqual(["variable", null]);
  expect(who(forge({}, { app, logins: [token] }))).toEqual(["token", null]);
  expect(who(forge({}, { app }))).toEqual(["owner", "club"]);
  expect(who(forge({}, { app }), "someone/notes")).toEqual(["app", null]);
  expect(who(forge({}, { app }), "someone/notes", false)).toEqual(["chosen", "someone"]);
});

it("knows how Git gets there", () => {
  expect(
    ["git@github.com:a/b.git", "ssh://git@host:22/a/b", "https://github.com/a/b", "/srv/b"].map(
      pushWay,
    ),
  ).toEqual(["ssh", "ssh", "https", null]);
});

it("gives no reason that does not fit to what T3 says", () => {
  const because = { account: "club", because: "owner", name: "judo-club" } as const;
  expect(explained(because, "Club")).toEqual({ ...because, account: "Club" });
  expect(explained(because, "someone")).toEqual({ account: "someone", because: null, name: "" });
  expect(explained(because, null)).toEqual({ ...because, account: null });
});
