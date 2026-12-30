/**
 * T3's `SshEnvironmentManager` waits until `/` on the other machine answers with 200. That is the web app, and a T3 Code
 * that runs without it answers 503 there for ever. Every T3 Code answers under the address below.
 */
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";

const ANSWERS = "/.well-known/t3/environment";

export const layerReady = Layer.effect(
  HttpClient.HttpClient,
  Effect.map(
    HttpClient.HttpClient,
    HttpClient.mapRequest((request) =>
      URL.canParse(request.url) && new URL(request.url).pathname === "/"
        ? HttpClientRequest.setUrl(request, new URL(ANSWERS, request.url))
        : request,
    ),
  ),
);
