#!/bin/sh
# What the public line gets: curl -fsSL https://raw.githubusercontent.com/OWNER/NAME/published/apps/tui/scripts/install.sh | sh
# It only starts the installer that belongs to the newest release, on the branch `published`, which nothing but scripts/release
# moves. People also copied this address with the branch tui/next, where we work. So this file knows nothing about a release
# and does not change with one. scripts/public-line tries both addresses.
# Unofficial. Not affiliated with, endorsed by or maintained by T3 Tools, Inc.
set -eu

main() {
  from=https://raw.githubusercontent.com/MGRAFF2006/t3code-tui
  # The second is the installer of 0.2.3. It serves until there is a release with the first, and later releases still know it.
  for file in published/apps/tui/scripts/installer.sh b38de226cc08eafac57e5a3cb96dca38418a6b68/apps/tui/scripts/install.sh; do
    if command -v curl >/dev/null 2>&1; then
      text=$(curl -fsL --connect-timeout 15 --retry 2 "$from/$file") || text=
    elif command -v wget >/dev/null 2>&1; then
      text=$(wget -q -T 30 -t 3 -O - "$from/$file") || text=
    else
      echo "Nothing was installed: it needs curl or wget." >&2
      exit 1
    fi
    [ -z "$text" ] || exec sh -c "$text" sh
  done
  echo "Nothing was installed: GitHub did not answer. Are you online?" >&2
  exit 1
}

main "$@"
