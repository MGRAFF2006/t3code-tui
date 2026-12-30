#!/bin/sh
# Installs or updates the T3 Code terminal client as ~/.local/bin/t3-tui, for this user only:
#   curl -fsSL https://raw.githubusercontent.com/MGRAFF2006/t3code-tui/tui/next/apps/tui/scripts/install.sh | sh
# T3_TUI_BIN=/some/folder installs elsewhere. `t3-tui update` runs this same script.
# T3_TUI_SERVER=http://localhost:8000 takes the files from a copy of the releases, for trying them out.
set -eu

repository=MGRAFF2006/t3code-tui
temporary=

say() { for sentence in "$@"; do printf '%s\n' "$sentence"; done; }
fail() {
  printf 't3-tui was not installed: %s\n' "$1" >&2
  shift
  for line in "$@"; do printf '%s\n' "$line" >&2; done
  exit 1
}
has() { command -v "$1" >/dev/null 2>&1; }
clean() { [ -z "$temporary" ] || rm -rf "$temporary"; }

# fetch ADDRESS FILE [show]: shows progress only for the big file, and only to a person.
fetch() {
  if has curl; then
    if [ "${3-}" = show ] && [ -t 2 ]; then
      curl -fL --connect-timeout 15 --retry 2 --progress-bar -o "$2" "$1"
    else
      curl -fsSL --connect-timeout 15 --retry 2 -o "$2" "$1"
    fi
  else
    wget -q -T 30 -t 3 -O "$2" "$1"
  fi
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

# The names of the releases, newest first, are all we need from GitHub's answer.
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

# Installs the program with a small one in front, which puts the terminal back after a crash. Where that cannot be had or does
# not start, nothing is changed and the program has to be installed by itself.
in_front() {
  small=t3-tui-parent-${system%-baseline}
  grep -q " [ *]$small\$" "$temporary/SHA256SUMS" || return 1
  fetch "$from/$small" "$temporary/$small" || return 1
  checked "$temporary" "$small"
  mkdir -p "$temporary/try/.t3-tui" "$inside" || return 1
  chmod 755 "$temporary/$small"
  mv "$temporary/$small" "$temporary/try/t3-tui"
  mv "$temporary/t3-tui" "$temporary/try/.t3-tui/t3-tui"
  if "$temporary/try/t3-tui" --version >/dev/null 2>&1 </dev/null; then
    mv -f "$temporary/try/.t3-tui/t3-tui" "$inside/t3-tui"
    mv -f "$temporary/try/t3-tui" "$target"
  else
    mv "$temporary/try/.t3-tui/t3-tui" "$temporary/t3-tui"
    rmdir "$inside" 2>/dev/null || :
    return 1
  fi
}

main() {
  [ -n "${HOME-}" ] || fail "HOME is not set."
  SHELL=${SHELL-}
  bin=${T3_TUI_BIN:-"$HOME/.local/bin"}
  target=$bin/t3-tui
  inside=$bin/.t3-tui
  api=${T3_TUI_SERVER:-https://api.github.com}
  web=${T3_TUI_SERVER:-https://github.com}

  has curl || has wget || fail "it needs curl or wget."
  for tool in gzip sha256sum mktemp; do has "$tool" || fail "it needs $tool."; done
  system=$(platform)
  file=t3-tui-$system.gz

  mkdir -p "$bin" 2>/dev/null && [ -w "$bin" ] || fail "$bin cannot be written to."
  [ ! -d "$target" ] || fail "$target is a folder."
  # Next to the target, so that the last step is one rename.
  temporary=$(mktemp -d "$bin/.t3-tui.XXXXXX") || fail "$bin cannot be written to."
  trap clean EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM HUP

  fetch "$api/repos/$repository/releases?per_page=30" "$temporary/releases" ||
    fail "GitHub did not answer. Are you online? It also refuses more than 60 questions an hour." "Nothing was changed."
  tag=$(newest "$temporary/releases")
  [ -n "$tag" ] || fail "there is no release yet at https://github.com/$repository/releases."
  version=${tag#tui-v}
  from=$web/$repository/releases/download/$tag

  old=
  if [ -x "$target" ]; then old=$("$target" --version 2>/dev/null </dev/null) || old=; fi
  old=${old%%+*}
  if [ "$old" = "$version" ] && [ -z "${T3_TUI_FORCE-}" ]; then
    # 0.2.0 updates itself without the small program, so that comes with the next update.
    if [ ! -e "$inside/t3-tui" ] && fetch "$from/SHA256SUMS" "$temporary/SHA256SUMS" &&
      { ln "$target" "$temporary/t3-tui" 2>/dev/null || cp "$target" "$temporary/t3-tui"; }; then
      in_front || :
    fi
    say "t3-tui $version is already the newest."
  else
    say "Getting t3-tui $version for $system"
    fetch "$from/SHA256SUMS" "$temporary/SHA256SUMS" || fail "its checksums could not be loaded." "Nothing was changed."
    fetch "$from/$file" "$temporary/$file" show ||
      fail "$file could not be loaded completely." "Nothing was changed. Try again."
    checked "$temporary" "$file"
    gzip -dc "$temporary/$file" >"$temporary/t3-tui" ||
      fail "the file could not be unpacked. Is the disk full?" "Nothing was changed."
    chmod 755 "$temporary/t3-tui"
    "$temporary/t3-tui" --version >/dev/null </dev/null ||
      fail "the new program does not start on this machine." "Nothing was changed."
    # A program that is running keeps the old file until it ends.
    if ! in_front; then
      mv -f "$temporary/t3-tui" "$target"
      rm -rf "$inside"
    fi
    if [ -n "$old" ]; then say "Updated $target from $old to $version."; else say "Installed $target, version $version."; fi
  fi

  [ -z "${T3_TUI_UPDATE-}" ] || return 0
  case ":$PATH:" in
    *":$bin:"*)
      first=$(command -v t3-tui || :)
      if [ -n "$first" ] && [ "$first" != "$target" ]; then
        say "" "Careful: \`t3-tui\` starts $first, which comes first on your PATH."
      fi
      say "Start it with: t3-tui"
      ;;
    *)
      say "" "$bin is not on your PATH. Add it once with:"
      path_line "$bin"
      say "Or start it with: $target"
      ;;
  esac
}

main "$@"
