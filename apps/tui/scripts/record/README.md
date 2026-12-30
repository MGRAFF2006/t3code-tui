# The recording

    apps/tui/scripts/record/record [COMMIT]

builds the program of a commit on the test box and films it in Alacritty: under a minute, 120x40, with the pressed keys
below. The film and seven pictures come to `~/.cache/tui-box/recording`. It takes three to five minutes.

- [story.ts](story.ts) has the threads and what the agent says, [film.py](film.py) the keys and how long each thing is seen.
- The server has a home of its own in `/tmp/demo` and port 7675. Both are gone afterwards.
- `SCRIPTS=here` takes the scripts as they are here and not those of the commit.
- On a busy box things come later than the keys expect. Look at the film before you show it.
