/** The newest T3 Code release. The same steps as `environment-maintenance.ts` in apps/mobile, which no package shares. */
// oxlint-disable effecttsgo/global-fetch -- a public page, outside any connection of this client
import {
  CLI_RELEASES_PAGE_URL,
  type CliReleaseChannel,
  cliReleaseIndexPageUrl,
  newestCliReleaseVersion,
} from "@t3tools/shared/cliRelease";
import * as Schema from "effect/Schema";

const Release = Schema.Struct({
  tag_name: Schema.String,
  draft: Schema.optionalKey(Schema.Boolean),
});
const decodeRelease = Schema.decodeUnknownSync(Release);
const decodeReleases = Schema.decodeUnknownSync(Schema.Array(Release));
const TIMEOUT_MS = 20_000;
const MOST_PAGES = 10;

async function get(url: string, accept: string): Promise<Response> {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { Accept: accept },
  });
  if (!response.ok) throw new Error(`GitHub answered ${response.status}. Try again later.`);
  return response;
}

export async function newestRelease(channel: CliReleaseChannel): Promise<string | null> {
  // The public pages do not count against the limit of GitHub's API.
  const releases =
    channel === "stable"
      ? [
          decodeRelease(
            await (await get(`${CLI_RELEASES_PAGE_URL}/latest`, "application/json")).json(),
          ),
        ]
      : [
          ...(
            await (await get(`${CLI_RELEASES_PAGE_URL}.atom`, "application/atom+xml")).text()
          ).matchAll(/<id>tag:github\.com,2008:Repository\/\d+\/([^<]+)<\/id>/gu),
        ].map(([, tag_name = ""]) => ({ tag_name }));
  let version = newestCliReleaseVersion(releases, channel);
  // The feed has ten entries, so nightlies can push a preview out of it.
  for (let page = 1; version === undefined && page <= MOST_PAGES; page += 1) {
    const listed = decodeReleases(
      await (await get(cliReleaseIndexPageUrl(page), "application/vnd.github+json")).json(),
    );
    version = newestCliReleaseVersion(listed, channel);
    if (listed.length < 100) break;
  }
  return version ?? null;
}
