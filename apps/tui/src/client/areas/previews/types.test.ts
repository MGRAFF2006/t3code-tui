import {
  DEFAULT_BROWSER_PROFILE_ID,
  INCOGNITO_BROWSER_PROFILE_ID,
} from "@t3tools/contracts/browserProfile";
import { PREVIEW_ZOOM_LEVELS } from "@t3tools/contracts/preview";
import { expect, it } from "vite-plus/test";
import { PRIVATE_PROFILE, USUAL_PROFILE, ZOOMS } from "./types.ts";

it("has the steps and names of T3, which the interface cannot load", () => {
  expect(ZOOMS).toEqual(PREVIEW_ZOOM_LEVELS);
  expect([USUAL_PROFILE, PRIVATE_PROFILE]).toEqual([
    DEFAULT_BROWSER_PROFILE_ID,
    INCOGNITO_BROWSER_PROFILE_ID,
  ]);
});
