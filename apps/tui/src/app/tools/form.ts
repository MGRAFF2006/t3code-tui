/** A server with tools as a form. What was filled in stays until it is saved, but never a secret. */
import type { ServerForm, ServerValue, Tools, ToolServer } from "../../client/areas/tools/types.ts";
import { formAction, formRow } from "../../ui/blocks/sheet.ts";
import { openQuote, readWords, writeWords } from "../command-line.ts";
import { startOver } from "../half-written.ts";
import { DOTS } from "../secrets/ask.ts";
import type { App, PickRow } from "../types.ts";
import { type Place, placeKey, placeName } from "./known.ts";

/** T3's rule, so that every agent can put it in front of a tool. */
const NAME = /^[a-z][a-z0-9_-]{0,47}$/u;
const NO_CLIENT = { id: "", secret: "", secretSaved: false, issuer: "", tokenEndpoint: "" };

const withoutSecrets = (form: ServerForm): ServerForm => ({
  ...form,
  values: form.values.map((value) => (value.secret ? { ...value, value: "" } : value)),
  client: form.client && { ...form.client, secret: "" },
});

const readForm = (text: string | null): ServerForm | null => {
  try {
    return text === null ? null : (JSON.parse(text) as ServerForm);
  } catch {
    return null;
  }
};

export function openServerForm(
  app: App,
  place: Place,
  tools: Tools,
  server: ToolServer | null,
  made: (name: string) => void,
): void {
  const file = `form:tools:${placeKey(place)}:${server?.id ?? ""}`;
  const isShared = server?.from === "agent";
  const known = readForm(app.kept.read(file));
  if (known) open(known);
  else
    void app
      .busy("Asking for its settings", tools.form(server?.id ?? null))
      .then((answer) => (answer.ok ? open(answer.form) : app.fail(answer.message)));

  function open(start: ServerForm): void {
    let form = start;
    let clientOpen = false;
    const change = (next: Partial<ServerForm>) => {
      form = { ...form, ...next };
      app.kept.write(file, JSON.stringify(withoutSecrets(form)));
      app.redraw();
    };
    const ask = (
      title: string,
      text: string,
      placeholder: string,
      use: (text: string) => string | null,
      more: { readonly about?: string; readonly secret?: boolean } = {},
    ) =>
      app.open({
        kind: "ask",
        title,
        text,
        placeholder,
        enter: "keep",
        ...more,
        run: (typed) => use(typed.trim()),
      });
    const put = (next: Partial<ServerForm>) => {
      change(next);
      return null;
    };

    const isCommand = () => form.kind === "command";
    const one = () => (isCommand() ? "variable" : "header");
    const setValue = (index: number, next: ServerValue | null) =>
      change({ values: form.values.toSpliced(index, 1, ...(next ? [next] : [])) });
    const askValue = (index: number, value: ServerValue) =>
      ask(
        value.name,
        value.secret ? "" : value.value,
        value.secret ? "Type or paste it" : "Its value",
        (text) => {
          if (text === "" && value.secret && value.saved === null)
            return "Something has to stand here.";
          setValue(index, { ...value, value: text });
          return null;
        },
        {
          secret: value.secret,
          about: value.secret
            ? `It is kept on ${place.host.label} and never shown again.${value.saved === null ? "" : " Empty: the kept one stays."}`
            : `\${NAME} reads it from the variables of ${place.host.label}.`,
        },
      );
    const askName = (before: string, use: (name: string) => void) =>
      ask(`Name of the ${one()}`, before, isCommand() ? "API_TOKEN" : "Authorization", (name) => {
        if (name === "") return "It needs a name.";
        if (name !== before && form.values.some((value) => value.name === name))
          return "There is one with this name already.";
        use(name);
        return null;
      });
    const addValue = () =>
      askName("", (name) => {
        const add = (secret: boolean) => {
          const index = form.values.length;
          askValue(index, { name, value: "", secret, saved: null });
        };
        app.open({
          kind: "choose",
          title: name,
          text: "Is it a secret?",
          answers: [
            {
              key: "1",
              label: "Secret",
              note: "hidden, and never shown again",
              run: () => add(true),
            },
            {
              key: "2",
              label: "Readable",
              note: "everybody here can see it",
              run: () => add(false),
            },
          ],
        });
      });
    const openValue = (index: number, value: ServerValue) =>
      app.open({
        kind: "choose",
        title: value.name,
        answers: [
          { key: "1", label: "Another value", run: () => askValue(index, value) },
          {
            key: "2",
            label: "Another name",
            run: () => askName(value.name, (name) => setValue(index, { ...value, name })),
          },
          { key: "x", label: "Remove it", run: () => setValue(index, null) },
        ],
      });
    const valueRows = (): ReadonlyArray<PickRow> => [
      ...form.values.map((value, index) => ({
        ...formRow(
          `value:${index}`,
          value.name,
          value.secret
            ? value.value === "" && value.saved === null
              ? "not typed yet"
              : DOTS
            : value.value || "empty",
          value.secret && value.value === "" && value.saved === null
            ? "it has to be typed"
            : undefined,
        ),
        run: () => openValue(index, value),
      })),
      { ...formRow("value:new", `Add ${one()}`, ""), run: addValue },
    ];

    const clientRows = (): ReadonlyArray<PickRow> => {
      const { client } = form;
      const now = client ?? NO_CLIENT;
      const set = (next: Partial<typeof NO_CLIENT>) => put({ client: { ...now, ...next } });
      return [
        {
          ...formRow(
            "client",
            "Own client",
            client === null ? "none" : client.id || "not written yet",
            "for the few services whose sign-in wants one",
          ),
          run: () => {
            clientOpen = !clientOpen;
            app.redraw();
          },
        },
        ...(clientOpen
          ? [
              {
                ...formRow("client:id", "  Id", now.id || "none"),
                run: () =>
                  ask("Id of the client", now.id, "The id the service gave you", (id) =>
                    set({ id }),
                  ),
              },
              {
                ...formRow(
                  "client:secret",
                  "  Secret",
                  now.secret !== "" || now.secretSaved ? DOTS : "none",
                ),
                run: () =>
                  ask("Secret of the client", "", "Type or paste it", (secret) => set({ secret }), {
                    secret: true,
                    about: `It is kept on ${place.host.label} and never shown again.`,
                  }),
              },
              {
                ...formRow("client:issuer", "  Issuer", now.issuer || "found by itself"),
                run: () =>
                  ask("Issuer", now.issuer, "https://login.example", (issuer) => set({ issuer })),
              },
              {
                ...formRow(
                  "client:token",
                  "  Token address",
                  now.tokenEndpoint || "found by itself",
                ),
                run: () =>
                  ask(
                    "Token address",
                    now.tokenEndpoint,
                    "https://login.example/token",
                    (tokenEndpoint) => set({ tokenEndpoint }),
                  ),
              },
              ...(client === null
                ? []
                : [
                    {
                      ...formRow("client:none", "", "Without an own client"),
                      run: () => {
                        clientOpen = false;
                        change({ client: null });
                      },
                    },
                  ]),
            ]
          : []),
      ];
    };

    const save = async () => {
      const name = form.name.trim();
      const done = await app.act(() => tools.save(isShared ? null : (server?.id ?? null), form), {
        say: `${name} is kept. Agents get it in their next session.`,
        busy: `Keeping ${name || "it"}`,
        inForm: true,
      });
      if (!done) return;
      app.kept.write(file, null);
      app.closeSheets();
      made(name);
    };
    const command = () =>
      writeWords([form.command, ...form.arguments].filter((word) => word !== ""));
    app.open({
      kind: "form",
      title: isShared
        ? `${server.name} for every agent on ${placeName(place)}`
        : (server?.name ?? `New server for ${placeName(place)}`),
      rows: () => [
        {
          ...formRow("name", "Name", form.name || "not written yet"),
          writes: true,
          run: () =>
            ask(
              "Name",
              form.name,
              "linear",
              (name) =>
                name === ""
                  ? "It needs a name."
                  : NAME.test(name)
                    ? put({ name })
                    : "Only small letters, digits, - and _, beginning with a letter.",
              {
                about: "Agents see it in front of its tools.",
              },
            ),
        },
        {
          ...formRow(
            "kind",
            "Runs",
            isCommand() ? `a command on ${place.host.label}` : "at an address",
          ),
          run: () => change({ kind: isCommand() ? "address" : "command" }),
        },
        isCommand()
          ? {
              ...formRow("command", "Command", command() || "not written yet"),
              writes: true,
              run: () =>
                ask(
                  "Command",
                  command(),
                  "npx -y some-server",
                  (line) => {
                    const problem = openQuote(line);
                    if (problem !== null) return problem;
                    const [first = "", ...rest] = readWords(line);
                    return put({ command: first, arguments: rest });
                  },
                  { about: "Spaces part the words, quotes keep them together." },
                ),
            }
          : {
              ...formRow("url", "Address", form.url || "not written yet"),
              writes: true,
              run: () =>
                ask("Address", form.url, "https://mcp.example.com/mcp", (url) => put({ url })),
            },
        ...valueRows(),
        ...(isCommand()
          ? [
              {
                ...formRow(
                  "starts",
                  "Starts",
                  form.everySession ? "with every session" : "when an agent first needs it",
                ),
                run: () => change({ everySession: !form.everySession }),
              },
            ]
          : clientRows()),
        ...startOver(app, {
          isAgain: () => known !== null,
          clear: () => {
            app.kept.write(file, null);
            app.closeSheets();
            openServerForm(app, place, tools, server, made);
          },
        }),
        { ...formAction("save", "Save"), run: () => void save() },
      ],
    });
    if (isShared) app.say("Its keys stay in the agent. Type them again here.");
  }
}
