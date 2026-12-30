/** Who may use a machine: signed-in clients, links that let one more in, and devices that ask. */
import type {
  Access,
  AccessLink,
  AccessRequest,
  AccessSession,
  PairingLink,
} from "../../client/areas/access/types.ts";
import type { Machine } from "../../client/areas/machines/types.ts";
import { paragraph } from "../../ui/blocks/text.ts";
import { age, until } from "../format.ts";
import { copyKey, createPeek } from "../masked.ts";
import { awayWords, isHostAway } from "../place-name.ts";
import type { App, PickRow } from "../types.ts";

/** Everything that opens a further sheet runs after this one is gone, so what is watched has to outlive it. */
export function openAccess(app: App, { environmentId, label }: Machine): void {
  const access = app.client.access(environmentId);
  const stop = access.subscribe(() => app.redraw("data"));
  let working = 0;
  let isOpen = true;
  let stopWaiting = () => {};
  const finish = () => {
    if (isOpen || working > 0) return;
    stopWaiting();
    stop();
    access.close();
  };
  const act = (...given: Parameters<App["act"]>) => {
    working += 1;
    return app.act(...given).finally(() => {
      working -= 1;
      finish();
    });
  };

  app.open({
    kind: "pick",
    title: `Who may use ${label}`,
    placeholder: "Type to filter",
    enter: "choose",
    get empty() {
      const { loading, unavailable } = access.get();
      if (isHostAway(app, environmentId)) return awayWords({ label });
      return unavailable ?? (loading ? "Loading" : "Nothing matches.");
    },
    rows: (query) => {
      const typed = query.trim().toLowerCase();
      return rowsOf(app, label, access, act).filter(({ title }) =>
        title.toLowerCase().includes(typed),
      );
    },
    closed: () => {
      isOpen = false;
      stopWaiting = app.whenFree(finish);
    },
  });
}

type Act = (...given: Parameters<App["act"]>) => Promise<boolean>;

function rowsOf(app: App, label: string, access: Access, act: Act): ReadonlyArray<PickRow> {
  const { unavailable, noLinks, sessions, links, requests } = access.get();
  if (unavailable !== null) return [];
  const now = app.clock.now();
  const others = sessions.filter(({ current }) => !current).length;
  return [
    ...requests.map((request) => ({
      key: `request:${request.id}`,
      title: `${request.name} asks to be let in`,
      bold: true,
      right: `code ${request.code}`,
      run: () => answer(app, label, access, act, request),
    })),
    {
      key: "new",
      title: "Let one more client in",
      disabled: noLinks,
      run: () => create(app, label, access, act),
    },
    ...links.map((link) => ({
      key: `link:${link.id}`,
      title: link.label ?? "A link without a name",
      note: "not used yet",
      right: until(link.expiresAt, now),
      run: () => dropLink(app, access, act, link),
    })),
    ...sessions.map((session) => ({
      key: `session:${session.id}`,
      title: session.name,
      note: [session.details, session.connect ? "over T3 Connect" : null]
        .filter(Boolean)
        .join(", "),
      right: session.current
        ? "this terminal"
        : session.connected
          ? "connected"
          : session.lastSeen === null
            ? "never connected"
            : age(session.lastSeen, now),
      disabled: session.current ? "this terminal" : null,
      run: () => dropSession(app, label, access, act, session),
    })),
    ...(others > 1
      ? [
          {
            key: "others",
            title: `Take away the access of all ${others} others`,
            run: () => dropOthers(app, label, access, others),
          },
        ]
      : []),
  ];
}

function answer(app: App, label: string, access: Access, act: Act, request: AccessRequest): void {
  const { id, name, code } = request;
  app.open({
    kind: "choose",
    title: `Let ${name} use ${label}?`,
    text: `Only say yes when that device shows the code ${code} too.`,
    answers: [
      {
        key: "y",
        label: "The code is the same, let it in",
        run: () => void act(() => access.answerRequest(id, true), { say: `${name} is let in.` }),
      },
      {
        key: "n",
        label: "Refuse it",
        run: () => void act(() => access.answerRequest(id, false), { say: `${name} was refused.` }),
      },
    ],
  });
}

function create(app: App, label: string, access: Access, act: Act): void {
  const make = (words: "read" | "full") =>
    void act(
      async () => {
        const made = await access.createLink({ access: words });
        if (!made.ok) return made;
        show(app, label, made.link);
        return { ok: true };
      },
      { busy: "Making a link" },
    );
  app.open({
    kind: "choose",
    title: `What may the new client do on ${label}?`,
    text: "The link lets in one client. Whoever has it can use it, so send it only to yourself.",
    answers: [
      {
        key: "1",
        label: "Only look",
        note: "threads, files and terminals",
        run: () => make("read"),
      },
      { key: "2", label: "Everything", note: "as T3's own apps", run: () => make("full") },
    ],
  });
}

/** It holds the code, so that only stands on the screen for a moment, when somebody asks for it. */
function show(app: App, label: string, { addresses, expiresAt }: PairingLink): void {
  const best = addresses[0];
  const peek = createPeek(app);
  app.open({
    kind: "text",
    title: `A link to ${label}`,
    status: `Works once, ${until(expiresAt, app.clock.now())}`,
    foot: () => "Open it on the other device, or paste it into “Pair with a machine”.",
    keys: best
      ? [
          { key: "c", label: "copy the first", run: () => copyKey(app, best.url) },
          { key: "l", label: "show for a moment", run: peek.show },
        ]
      : [],
    lines: (width) =>
      addresses.flatMap(({ name, url }) => [
        ...paragraph(name, width, { style: { ink: "quiet" } }),
        ...paragraph(peek.of(url), width),
        { spans: [] },
      ]),
  });
}

function dropLink(app: App, access: Access, act: Act, { id, label }: AccessLink): void {
  app.open({
    kind: "choose",
    title: `Withdraw ${label ?? "this link"}?`,
    text: "Nobody can come in with it any more.",
    answers: [
      {
        key: "y",
        label: "Withdraw it",
        run: () => void act(() => access.revokeLink(id), { say: "The link is withdrawn." }),
      },
      { key: "n", label: "Leave it", run: () => {} },
    ],
  });
}

function dropSession(
  app: App,
  label: string,
  access: Access,
  act: Act,
  { id, name, connect }: AccessSession,
): void {
  app.open({
    kind: "choose",
    title: `Take away the access of ${name}?`,
    text: connect
      ? `It comes over T3 Connect, so it can come back unless ${label} asks before it lets devices in.`
      : `It has to be paired again to use ${label}.`,
    answers: [
      {
        key: "y",
        label: "Take it away",
        run: () =>
          void act(() => access.revokeSession(id), { say: `${name} has no access any more.` }),
      },
      { key: "n", label: "Leave it", run: () => {} },
    ],
  });
}

function dropOthers(app: App, label: string, access: Access, others: number): void {
  app.open({
    kind: "choose",
    title: `Take away the access of all ${others} others?`,
    text: `Your phone, browsers and other terminals have to be paired with ${label} again. This terminal stays.`,
    answers: [
      {
        key: "y",
        label: "Take it away from all of them",
        run: () =>
          void app.busy("Taking the access away", access.revokeOthers()).then((done) => {
            if (done.ok) app.say(`${done.count} clients have no access any more.`);
            else app.fail(done.message);
          }),
      },
      { key: "n", label: "Leave them", run: () => {} },
    ],
  });
}
