import { expect, it } from "vite-plus/test";
import { masked } from "./masked.ts";

it.each([
  ["https://nas.example.net/api/hooks/task-1/s3cret", "https://nas.example.net/api/hooks/••••"],
  ["https://relay.example.net/v1/hooks/s3cret?x=1", "https://relay.example.net/v1/hooks/••••"],
  ["http://10.0.0.2:3773/pair#token=s3cret", "http://10.0.0.2:3773/pair#token=••••"],
  [
    "https://app.example.net/pair?host=nas&token=s3cret&x=1",
    "https://app.example.net/pair?host=nas&token=••••&x=1",
  ],
  ["https://app.example.net/guest#s3cret", "https://app.example.net/guest#••••"],
  ["http://localhost:5173/scores", "http://localhost:5173/scores"],
])("hides only what is a key in %s", (address, shown) => expect(masked(address)).toBe(shown));
