/** Files for the box, in an open thread and on the page for a new one. */
import { fromText } from "../../ui/editor/document.ts";
import { insert } from "../../ui/editor/paste.ts";
import { needing } from "../rights.ts";
import type { Action } from "../types.ts";
import { pickFile } from "./attach-file.ts";
import { pasteImage } from "./attach.ts";
import { attachAll, pastedIn } from "./pasted-files.ts";
import { fileDeskOf } from "./types.ts";

const where = ["conversation", "new-thread"];

export const fileActions: ReadonlyArray<Action> = needing(
  { "box.attach": "orchestration:operate", "box.attachPasted": "orchestration:operate" },
  [
    {
      id: "box.image",
      name: "Paste an image",
      terms: ["attach", "picture", "clipboard", "screenshot"],
      keys: ["ctrl+v"],
      where,
      help: "paste an image",
      when: (app) => fileDeskOf(app) !== null,
      run: (app) => {
        const desk = fileDeskOf(app);
        if (desk) pasteImage(desk);
      },
    },
    {
      id: "box.attach",
      name: "Attach file",
      terms: ["upload", "image", "picture", "folder", "add"],
      where,
      when: (app) => fileDeskOf(app) !== null,
      run: (app) => {
        const desk = fileDeskOf(app);
        if (!desk) return;
        const { box } = desk;
        pickFile(app, {
          file: (path) => {
            desk.go("write");
            void box.attach({ path });
          },
          folder: (path) => {
            desk.go("write");
            box.change(insert(box.line(), fromText(`${path} `)));
          },
        });
      },
    },
    {
      id: "box.attachPasted",
      name: (app) => {
        const { length } = pastedIn(app);
        return length > 1
          ? `Attach the ${length} files instead of their paths`
          : "Attach the file instead of its path";
      },
      terms: ["upload", "files", "paths", "dropped", "pasted"],
      where,
      first: true,
      when: (app) => pastedIn(app).length > 0,
      run: (app) => {
        const desk = fileDeskOf(app);
        if (desk) void attachAll(desk);
      },
    },
  ],
  (app) => fileDeskOf(app)?.host()?.environmentId ?? app.target()?.ref.environmentId,
);
