#!/bin/sh
# @OLD@ is called @NEW@ now.
# This leads from the old name to the new one. A release has it in place of the files that @OLD@ 0.2 looks for: that program
# updates itself with the installer it brought along, which knows only the old names, tries what it got with `--version` and
# puts it at the old place. So the new program has to be there once that try went well. `scripts/package` fills in the names
# and scripts/installer.sh of the same release.
set -eu

self=$(readlink -f "$0")
here=${self%/*}
comes=
case "$here" in
  */.@OLD@.??????)
    bin=${here%/*}
    comes=yes
    ;;
  */.@OLD@.??????/try) bin=${here%/*/*} ;;
  */.@OLD@) bin=${here%/*} ;;
  *) bin=$here ;;
esac

installer() {
  cat <<'END_OF_INSTALLER'
@INSTALLER@
END_OF_INSTALLER
}

if [ -n "$comes" ]; then
  # The old installer throws the usual output away. When this fails, it changes nothing.
  {
    printf '%s\n' "@OLD@ is called @NEW@ now."
    installer | env "@VARIABLES@_BIN=$bin" @VARIABLES@_UPDATE=1 /bin/sh -s || {
      printf '%s\n' "So @OLD@ stays as it was."
      exit 1
    }
    printf '%s\n' "Both names start it: @NEW@ and @OLD@."
  } >&2
fi

if [ ! -x "$bin/@NEW@" ]; then
  printf '%s\n' "@OLD@ is called @NEW@ now, and $bin/@NEW@ is not there any more." >&2
  exit 127
fi

# Once a week, and only to a person: a script, a status bar or a key of the desktop gets what it always got.
case "${1-}" in
  list | new | send | run | --*) ;;
  *)
    folder=${XDG_CACHE_HOME:-${HOME-}/.cache}/@OLD@
    if [ -t 1 ] && [ -t 2 ] && [ -z "$(find "$folder/new-name" -mtime -7 2>/dev/null)" ] &&
      mkdir -p "$folder" 2>/dev/null && touch "$folder/new-name" 2>/dev/null; then
      printf '%s\n' "@OLD@ is called @NEW@ now. Both names start it."
    fi
    ;;
esac
exec "$bin/@NEW@" "$@"
