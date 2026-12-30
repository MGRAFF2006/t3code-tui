/**
 * Browser profiles: cookies of their own for some tabs. T3 keeps the list with each client and the cookies on the machine, by
 * the profile's id, so this client has a list of its own.
 */
// oxlint-disable effecttsgo/crypto-random-uuid -- no Effect in this layer
import {
  PRIVATE_PROFILE,
  type Previews,
  USUAL_PROFILE,
} from "../../client/areas/previews/types.ts";
import type { App } from "../types.ts";

const KEPT = "browser-profiles";
const LONGEST = 48;
/** T3 has two more by itself. */
const MOST = 22;

export interface Profile {
  readonly id: string;
  readonly name: string;
}
interface Known {
  readonly own: ReadonlyArray<Profile>;
  /** For tabs opened here. */
  readonly usual: string;
}
const USUAL: ReadonlyArray<Profile> = [
  { id: USUAL_PROFILE, name: "Default" },
  { id: PRIVATE_PROFILE, name: "Incognito" },
];

function known(app: App): Known {
  try {
    const { own, usual } = JSON.parse(app.kept.read(KEPT) ?? "{}") as Partial<Known>;
    return {
      own: (own ?? []).filter(
        (each) => typeof each?.id === "string" && typeof each.name === "string",
      ),
      usual: typeof usual === "string" ? usual : USUAL_PROFILE,
    };
  } catch {
    return { own: [], usual: USUAL_PROFILE };
  }
}
const keep = (app: App, next: Known): boolean => {
  const problem = app.kept.write(KEPT, JSON.stringify(next));
  if (problem !== null) app.fail(problem);
  return problem === null;
};
const all = (app: App) => [...USUAL, ...known(app).own];

export const usualProfile = (app: App): string => {
  const { usual } = known(app);
  return all(app).some(({ id }) => id === usual) ? usual : USUAL_PROFILE;
};
export const profileName = (app: App, id: string): string =>
  all(app).find((each) => each.id === id)?.name ?? id;

function create(app: App, then: (profile: Profile) => void): void {
  app.open({
    kind: "ask",
    title: "New browser profile",
    about: "Tabs of it have cookies and sign-ins of their own, on each machine.",
    placeholder: "Work",
    enter: "make it",
    run: (typed) => {
      const name = typed.trim();
      const { own, usual } = known(app);
      if (name === "") return "It needs a name.";
      if (name.length > LONGEST) return `At most ${LONGEST} characters.`;
      if (all(app).some((each) => each.name.toLowerCase() === name.toLowerCase()))
        return "There is one of that name.";
      if (own.length >= MOST) return `T3 takes at most ${MOST} profiles of your own.`;
      const profile = { id: crypto.randomUUID(), name };
      if (keep(app, { own: [...own, profile], usual })) then(profile);
      return null;
    },
  });
}

function manage(app: App, previews: Previews, machine: string, profile: Profile): void {
  const { own, usual } = known(app);
  const isOwn = own.some(({ id }) => id === profile.id);
  const empty = (then: () => void) =>
    void app
      .act(() => previews.clearProfile(profile.id), {
        busy: `Emptying ${profile.name}`,
        say: `${profile.name} has no cookies and sign-ins on ${machine} any more.`,
      })
      .then((ok) => ok && then());
  app.open({
    kind: "choose",
    title: `Browser profile “${profile.name}”`,
    text:
      profile.id === PRIVATE_PROFILE
        ? "Nothing of it is kept once its tabs are closed."
        : `Its cookies and sign-ins are on ${machine}, and apart on every other machine.`,
    answers: [
      { key: "n", label: "Leave it", run: () => {} },
      ...(profile.id === usual
        ? []
        : [
            {
              key: "1",
              label: "Use it for new tabs",
              run: () => {
                if (keep(app, { own, usual: profile.id }))
                  app.say(`New tabs opened here use ${profile.name}.`);
              },
            },
          ]),
      {
        key: "2",
        label: `Empty it on ${machine}`,
        note: "its tabs are closed, you are signed out there",
        run: () => empty(() => {}),
      },
      ...(isOwn
        ? [
            {
              key: "3",
              label: "Remove it",
              note: `and empty it on ${machine}`,
              run: () =>
                empty(() =>
                  keep(app, {
                    own: own.filter(({ id }) => id !== profile.id),
                    usual: usual === profile.id ? USUAL_PROFILE : usual,
                  }),
                ),
            },
          ]
        : []),
    ],
  });
}

const picks = (app: App, title: string, enter: string, run: (profile: Profile) => void): void =>
  app.open({
    kind: "pick",
    title,
    placeholder: "Type to filter",
    enter,
    rows: (query) => {
      const { usual } = known(app);
      const wanted = query.trim().toLowerCase();
      return [
        ...all(app)
          .filter(({ name }) => name.toLowerCase().includes(wanted))
          .map((profile) => ({
            key: profile.id,
            title: profile.name,
            note:
              profile.id === usual
                ? "for new tabs"
                : profile.id === PRIVATE_PROFILE
                  ? "nothing is kept"
                  : undefined,
            run: () => run(profile),
          })),
        { key: "new", title: "New profile", acts: true, run: () => create(app, run) },
      ];
    },
  });

export const openProfiles = (app: App, previews: Previews, machine: string): void =>
  picks(app, "Browser profiles", "choose", (profile) => manage(app, previews, machine, profile));
export const pickProfile = (app: App, run: (profile: Profile) => void): void =>
  picks(app, "New tab with the profile", "take it", run);
