#!/bin/sh
# Installs or updates Noname, your T3 Code threads in the terminal, as ~/.local/bin/noname, for this user only:
# scripts/install.sh, which is what people run, starts the one of the newest release.
# Unofficial. Not affiliated with, endorsed by or maintained by T3 Tools, Inc.
# NONAME_BIN=/some/folder installs elsewhere. `noname update` runs this same script.
# NONAME_SERVER=http://localhost:8000 takes the files from a copy of the releases, for trying them out.
set -eu

name=noname
repository=MGRAFF2006/t3code-tui
# The same repository on GitHub, also when somebody gives it another name.
number=1420824850
temporary=
why=

say() { for sentence in "$@"; do printf '%s\n' "$sentence"; done; }
fail() {
  printf '%s was not installed: %s\n' "$name" "$1" >&2
  shift
  for line in "$@"; do printf '%s\n' "$line" >&2; done
  exit 1
}
has() { command -v "$1" >/dev/null 2>&1; }
clean() { [ -z "$temporary" ] || rm -rf "$temporary"; }

# fetch ADDRESS FILE [show]: shows progress only for the big file, and only to a person. Says in $why what went wrong.
# GitHub refuses now and then for a moment, so that and a lost connection are tried again. What is not there stays so.
fetch() {
  for pause in 1 3 5 0; do
    code=
    status=0
    if has curl; then
      if [ "${3-}" = show ] && [ -t 2 ]; then
        code=$(curl -fL --connect-timeout 15 --progress-bar -w '%{http_code}' -o "$2" "$1") || status=$?
      else
        code=$(curl -fsL --connect-timeout 15 -w '%{http_code}' -o "$2" "$1") || status=$?
      fi
      # Only of what a server or the way to it can do. A full disk is no better a second later.
      case "$status" in 0) return 0 ;; 5 | 6 | 7 | 16 | 18 | 28 | 35 | 52 | 55 | 56 | 92) code=000 ;; 22) ;; *) code=no ;; esac
    else
      wget -nv -T 30 -t 1 -O "$2" "$1" 2>"$temporary/said" || status=$?
      [ "$status" != 0 ] || return 0
      # `ERROR 503: ` or, on small systems, `HTTP/1.1 503 `
      code=$(sed -n 's/.*ERROR \([0-9]\{3\}\):.*/\1/p; s/.*HTTP\/[0-9.]* \([0-9]\{3\}\).*/\1/p' "$temporary/said" | tail -n 1)
      [ "$status" != 3 ] || code=no
    fi
    case "$code" in
      '' | 000) why="GitHub did not answer. Are you online?" ;;
      403 | 429) why="GitHub refused with $code. It allows only 60 questions an hour." ;;
      no) why="the file could not be written. Is the disk full?" ;;
      *) why="GitHub answered with $code." ;;
    esac
    case "$code" in '' | 000 | 408 | 429 | 5??) ;; *) return 1 ;; esac
    [ "$pause" != 0 ] || return 1
    case "$code" in '' | 000) short="No answer" ;; *) short="GitHub answered with $code" ;; esac
    printf '%s. Trying again in %s s.\n' "$short" "$pause" >&2
    sleep "$pause"
  done
}

platform() {
  case "$(uname -s)" in
    Linux) ;;
    Darwin) fail "there is no version for macOS yet." ;;
    *) fail "there is no version for $(uname -s)." ;;
  esac
  for loader in /lib/ld-musl-*; do
    if [ -e "$loader" ] && ! [ -e /lib64/ld-linux-x86-64.so.2 ] && ! [ -e /lib/ld-linux-aarch64.so.1 ]; then
      fail "this system uses musl, and the program needs glibc."
    fi
  done
  case "$(uname -m)" in
    x86_64 | amd64)
      if grep -qw avx2 /proc/cpuinfo 2>/dev/null; then say linux-x64; else say linux-x64-baseline; fi
      ;;
    aarch64 | arm64) say linux-arm64 ;;
    *) fail "there is no version for $(uname -m) processors." ;;
  esac
}

# Sets $version and $from, where its files lie. The branch `published` stands on the newest release, and reading a file there
# is not counted. GitHub's API is only the second way: it answers 60 questions an hour for everybody behind one address.
find_newest() {
  version=
  if fetch "$raw/$repository/published/apps/tui/package.json" "$temporary/package"; then
    version=$(sed -n 's/^  "version": "\([0-9][0-9A-Za-z.-]*\)",\{0,1\}$/\1/p' "$temporary/package" | head -n 1)
    from=$web/$repository/releases/download/tui-v$version
  fi
  [ -z "$version" ] || return 0
  fetch "$api/repositories/$number/releases?per_page=30" "$temporary/releases" || fail "$why" "Nothing was changed."
  tag=$(newest "$temporary/releases")
  [ -n "$tag" ] || fail "there is no release yet."
  version=${tag#tui-v}
  from=$(place "$temporary/releases" "$tag")
  [ -n "$from" ] || fail "the release $tag has no files." "Nothing was changed."
  from=$web$from
}

# later ONE OTHER: whether ONE comes after OTHER. 0.3.0-beta.2 comes before 0.3.0.
later() {
  [ "$1" != "$2" ] && [ "$(printf '%s\n' "$1" "$2" | tr - '~' | sort -V | tail -n 1 | tr '~' -)" = "$1" ]
}

# The names of the releases, newest first.
newest() {
  tr ',{' '\n\n' <"$1" |
    sed -n 's/^[[:space:]]*"tag_name"[[:space:]]*:[[:space:]]*"\(tui-v[0-9A-Za-z.-]*\)".*/\1/p' | head -n 1
}

path_line() {
  # The literal $HOME and $PATH belong into the person's file.
  # shellcheck disable=SC2016
  case "$1" in "$HOME"/*) folder="\$HOME${1#"$HOME"}" ;; *) folder=$1 ;; esac
  case "${SHELL##*/}" in
    fish) say "  fish_add_path \"$folder\"" ;;
    zsh) say "  echo 'export PATH=\"$folder:\$PATH\"' >> ~/.zshrc && exec zsh" ;;
    bash) say "  echo 'export PATH=\"$folder:\$PATH\"' >> ~/.bashrc && exec bash" ;;
    *) say "  export PATH=\"$folder:\$PATH\"" ;;
  esac
}

# checked FOLDER FILE: against the SHA256SUMS there.
checked() {
  wanted=$(sed -n "s/^\([0-9a-f]\{64\}\) [ *]$2\$/\1/p" "$1/SHA256SUMS")
  [ -n "$wanted" ] || fail "the release has no checksum for $2." "Nothing was changed."
  got=$(sha256sum "$1/$2")
  [ "${got%% *}" = "$wanted" ] ||
    fail "the download is damaged: its checksum is wrong." "Nothing was changed. Try again."
}

# Where the files of a release lie: "/OWNER/NAME/releases/download/TAG", from the address of its first file.
place() {
  tr ',{' '\n\n' <"$1" |
    sed -n "s|^[[:space:]]*\"browser_download_url\"[[:space:]]*:[[:space:]]*\"https://github.com\(/[^\"]*/$2\)/[^/\"]*\".*|\1|p" | head -n 1
}

# Installs the program with a small one in front, which puts the terminal back after a crash. Where that cannot be had or does
# not start, nothing is changed and the program has to be installed by itself.
in_front() {
  small=$name-parent-${system%-baseline}
  grep -q " [ *]$small\$" "$temporary/SHA256SUMS" || return 1
  fetch "$from/$small" "$temporary/$small" || return 1
  checked "$temporary" "$small"
  mkdir -p "$temporary/try/.$name" "$inside" || return 1
  chmod 755 "$temporary/$small"
  mv "$temporary/$small" "$temporary/try/$name"
  mv "$temporary/$name" "$temporary/try/.$name/$name"
  if "$temporary/try/$name" --version >/dev/null 2>&1 </dev/null; then
    mv -f "$temporary/try/.$name/$name" "$inside/$name"
    mv -f "$temporary/try/$name" "$target"
  else
    mv "$temporary/try/.$name/$name" "$temporary/$name"
    rmdir "$inside" 2>/dev/null || :
    return 1
  fi
}

main() {
  [ -n "${HOME-}" ] || fail "HOME is not set."
  SHELL=${SHELL-}
  bin=${NONAME_BIN:-${T3_TUI_BIN:-"$HOME/.local/bin"}}
  target=$bin/$name
  inside=$bin/.$name
  server=${NONAME_SERVER:-${T3_TUI_SERVER-}}
  api=${server:-https://api.github.com}
  web=${server:-https://github.com}
  raw=${server:-https://raw.githubusercontent.com}

  has curl || has wget || fail "it needs curl or wget."
  for tool in gzip sha256sum mktemp; do has "$tool" || fail "it needs $tool."; done
  system=$(platform)
  file=$name-$system.gz

  mkdir -p "$bin" 2>/dev/null && [ -w "$bin" ] || fail "$bin cannot be written to."
  [ ! -d "$target" ] || fail "$target is a folder."
  # Next to the target, so that the last step is one rename.
  temporary=$(mktemp -d "$bin/.$name.XXXXXX") || fail "$bin cannot be written to."
  trap clean EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM HUP

  find_newest

  old=
  if [ -x "$target" ]; then old=$("$target" --version 2>/dev/null </dev/null) || old=; fi
  old=${old%%+*}
  if [ "$old" = "$version" ] && [ -z "${NONAME_FORCE-}" ]; then
    say "$name $version is already the newest."
  elif [ -n "$old" ] && later "$old" "$version" && [ -z "${NONAME_FORCE-}" ]; then
    # Some minutes after a release GitHub can still name the one before.
    say "$name $old stays. GitHub names $version as the newest."
  else
    say "Getting $name $version for $system"
    fetch "$from/SHA256SUMS" "$temporary/SHA256SUMS" || fail "its checksums could not be loaded. $why" "Nothing was changed."
    fetch "$from/$file" "$temporary/$file" show ||
      fail "$file could not be loaded completely. $why" "Nothing was changed. Try again."
    checked "$temporary" "$file"
    gzip -dc "$temporary/$file" >"$temporary/$name" ||
      fail "the file could not be unpacked. Is the disk full?" "Nothing was changed."
    chmod 755 "$temporary/$name"
    "$temporary/$name" --version >/dev/null </dev/null ||
      fail "the new program does not start on this machine." "Nothing was changed."
    # A program that is running keeps the old file until it ends.
    if ! in_front; then
      mv -f "$temporary/$name" "$target"
      rm -rf "$inside"
    fi
    if [ -n "$old" ]; then say "Updated $target from $old to $version."; else say "Installed $target, version $version."; fi
  fi

  [ -z "${NONAME_UPDATE-}" ] || return 0
  say "Unofficial. Not affiliated with, endorsed by or maintained by T3 Tools, Inc."
  case ":$PATH:" in
    *":$bin:"*)
      first=$(command -v "$name" || :)
      if [ -n "$first" ] && [ "$first" != "$target" ]; then
        say "" "Careful: \`$name\` starts $first, which comes first on your PATH."
      fi
      say "Start it with: $name"
      ;;
    *)
      say "" "$bin is not on your PATH. Add it once with:"
      path_line "$bin"
      say "Or start it with: $target"
      ;;
  esac
}

main "$@"
