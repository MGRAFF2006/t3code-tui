/**
 * Tests never find the T3 server, the settings or the credentials of whoever runs them: their shell can name all of that,
 * and a client signs in to a server it finds. This comes before everything that asks where home is. The folder is not there,
 * and what appears in it says which test writes where it should not. The build leaves this out.
 */
// oxlint-disable effecttsgo/node-builtin-import -- runs before everything else
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

if (process.env.VITEST !== undefined) {
  const home = NodePath.join(NodeOS.tmpdir(), "tui-tests-have-no-home");
  Object.assign(process.env, {
    HOME: home,
    T3CODE_HOME: NodePath.join(home, ".t3"),
    XDG_CONFIG_HOME: NodePath.join(home, ".config"),
    XDG_CACHE_HOME: NodePath.join(home, ".cache"),
    XDG_STATE_HOME: NodePath.join(home, ".local/state"),
    XDG_DATA_HOME: NodePath.join(home, ".local/share"),
  });
}
