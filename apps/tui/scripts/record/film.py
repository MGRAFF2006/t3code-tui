#!/usr/bin/env python3
"""film.py HOME PROGRAM OUT SERVER_FOLDER: opens the program in Alacritty on a screen of its own, plays the film and takes the
pictures. Runs on the test box with Xvfb, xdotool, ffmpeg and ImageMagick; on-box prepares everything else."""
import json, os, random, re, signal, subprocess as sp, sys, time
from pathlib import Path

HOME, PROGRAM, OUT, SERVER = Path(sys.argv[1]), sys.argv[2], Path(sys.argv[3]), sys.argv[4]
COMMAND = re.search(r'COMMAND = "(\w+)"', (Path(__file__).parents[2] / "src/name.ts").read_text())[1]
HERE = Path(__file__).parent
FONT, STRIP, SIZE = "MesloLGS Nerd Font Mono", 46, 13.5
ENV = {k: v for k, v in os.environ.items() if not re.match(r"SSH_|TMUX|STY|XDG_|LC_|WAYLAND|T3CODE_HOME", k)}
ENV |= {"HOME": str(HOME), "DISPLAY": f":{random.randint(200, 4000)}", "LIBGL_ALWAYS_SOFTWARE": "1", "LANG": "C.UTF-8",
        "SHELL": "/bin/bash", "PATH": f"{HOME}/bin:{os.environ['PATH']}"}
random.seed(4)
running = []


def start(*args, **more):
    running.append(sp.Popen(args, env=ENV, cwd=HOME / "Projects/scoreboard", **{"stdout": sp.DEVNULL, "stderr": sp.DEVNULL, **more}))
    return running[-1]


def tool(*args):
    return sp.run(["xdotool", *map(str, args)], env=ENV, capture_output=True, text=True).stdout.strip()


class Window:
    def __init__(self, columns, rows, size):
        self.terminal = start("alacritty", "--config-file", str(HERE / "alacritty.toml"),
            "-o", f"font.size={size}", "-o", f"window.dimensions.columns={columns}", "-o", f"window.dimensions.lines={rows}")
        self.id = ""
        while not self.id:
            time.sleep(0.1)
            self.id = tool("search", "--onlyvisible", "--class", "Alacritty").split("\n")[-1]
        time.sleep(1)
        tool("windowmove", self.id, 0, 0)
        tool("windowfocus", self.id)
        shape = dict(re.findall(r"(WIDTH|HEIGHT)=(\d+)", tool("getwindowgeometry", "--shell", self.id)))
        self.width, self.height = int(shape["WIDTH"]), int(shape["HEIGHT"])

    def picture(self, name):
        sp.run(["import", "-window", self.id, str(OUT / f"{name}.png")], env=ENV, check=True)

    def close(self):
        self.terminal.terminate()
        self.terminal.wait()


said = []  # (when, key, words)


class Screen:
    """The text on the screen, read from what the program writes."""
    def __init__(self, columns, rows):
        self.log = HOME / "screen.log"
        self.log.write_bytes(b"")
        self.reader = start("node", str(HERE / "screen.ts"), str(self.log), str(columns), str(rows), stdin=sp.PIPE, stdout=sp.PIPE,
            stderr=None, text=True)
        self.name = "the start"

    def text(self):
        self.reader.stdin.write("\n")
        self.reader.stdin.flush()
        return json.loads(self.reader.stdout.readline())

    def shows(self, *wanted, without=(), within=12):
        """Waits until all of it is there, and ends the film with a picture of the screen when it does not come."""
        end = time.time() + within
        while True:
            now = self.text()
            missing = [each for each in wanted if not re.search(each, now)] + [f"not {each}" for each in without if re.search(each, now)]
            if not missing:
                return
            if time.time() > end:
                raise SystemExit(f"FAILED at {self.name}. Missing on the screen: {missing}\n{now}")
            time.sleep(0.05)


def scene(caption, words):
    """A caption, once what came before it has really happened."""
    said.append((time.time(), caption, words))
    screen.name = f"“{caption}  {words}”"
    time.sleep(0.2)


def keys(names, after=0.0):
    for name in names.split():
        tool("key", name)
        time.sleep(0.05)
    time.sleep(after)


def text(what, pace=46):
    # In small pieces, so that the pace is not that of a machine.
    for piece in re.findall(r"\S+\s*", what):
        tool("type", "--delay", random.randint(pace - 14, pace + 14), "--", piece)
        time.sleep(random.uniform(0.02, 0.09))
    time.sleep(0.2)


def see(*wanted, hold=1.0, **more):
    """What has to be there now, and how long somebody needs to look at it."""
    screen.shows(*wanted, **more)
    time.sleep(hold)


BROKEN = ("talks to T3 stopped", "not connected", "Provider error")


def prepare():
    """The first start signs in and fills the list that the next one shows at once. Some threads were read before."""
    text(COMMAND, pace=20)
    keys("Return")
    see("Nightly backup", "2 need you", "Kontaktformular", without=("connecting",), within=40)
    for title, answer in (("golden score", "Pause of 5 s"), ("größere", "kanji keep"), ("member list", "0.8 s earlier"), ("alert", "file now"), ("kontakt", "Mindestzeit")):
        keys("ctrl+k")
        see("Threads and commands", hold=0.2)
        text(title, pace=20)
        see(f"(?i)▎.*{title}", hold=0.3)
        keys("Return")
        see(answer, hold=0.8)
    keys("ctrl+q", after=1)


def story(window):
    picture = window.picture
    time.sleep(0.6)
    scene(COMMAND, "your threads are there at once")
    text(COMMAND)
    keys("Return")
    see("Nightly backup", "Golden score", "2 need you", "settled", without=BROKEN, hold=1.7)
    picture("120x40-threads")
    scene("Ctrl+G", "to the one that needs you")
    keys("ctrl+g")
    see("Run this command", "restic", "y  Allow once", hold=2.4)
    picture("120x40-approval")
    scene("Y", "yes, run it")
    keys("y")
    see("Allowed once", hold=1.0)
    scene("Ctrl+G", "the next one: a question")
    keys("ctrl+g")
    see("Which sound should end", "1  A long horn", hold=1.7)
    scene("1", "the first answer")
    keys("1")
    see("should end the match\\?  A long horn", hold=0.9)
    scene("Ctrl+N", "a new thread, supervised")
    keys("ctrl+n")
    see("What should the agent do", "Project +scoreboard", "Supervised", hold=0.9)
    scene("Type", "what the agent should do")
    text("Zeig die Restzeit im Golden Score auch auf dem großen Display.")
    see("❯ Zeig die Restzeit .* großen Display\\.", hold=0.2)
    scene("Enter", "start it")
    keys("Return")
    # The line under the list is about the thread that is open.
    see("Die Uhr läuft im Golden", "(?m)^ scoreboard +Working", without=BROKEN, hold=1.2)
    scene("Type", "the next thing, while it works")
    text("Und denk an den Seitenwechsel.")
    see("❯ Und denk", "Running vp run display", hold=0.1)
    scene("Enter", "it waits for its turn")
    keys("Return")
    see("Und denk an den Seitenwechsel\\. +queued", hold=1.2)
    scene("Ctrl+S", "or goes in right now")
    keys("ctrl+s")
    see("Edited +src/match.ts", "Ran +vp test", without=BROKEN, hold=0.1)
    picture("120x40-stream")
    see("31 Tests sind", "2 files changed", without=("Working",), hold=1.2)
    scene("Ctrl+D", "what changed")
    keys("ctrl+d")
    see("MainDisplay.tsx", "match.swapped", "readonly swapped", hold=0.9)
    scene("↓", "line by line")
    keys("Down " * 10)
    scene("I", "comment on this line")
    keys("i")
    see("Comment on line 9 of MainDisplay", hold=0.1)
    text("Bitte auch testen.")
    scene("Enter", "goes with the next message")
    keys("Return")
    see("You, goes with your next message", "Bitte auch testen", hold=1.1)
    scene("Ctrl+P", "any file")
    keys("ctrl+p")
    see("Name, folder/", hold=0.1)
    text("matchclock")
    see("▎.*useMatchClock.ts", hold=0.4)
    keys("Return")
    see("useMatchClock\\(limit", "Line 1 of", hold=1.2)
    scene("Ctrl+T", "a shell in the same folder")
    keys("ctrl+t")
    see("Terminal 1", "scoreboard \\$", hold=0.2)
    text("git diff --stat")
    keys("Return")
    see("2 files changed, 7 insertions", hold=1.2)
    scene("Ctrl+T", "and back")
    keys("ctrl+t", after=0.3)
    keys("Escape Escape")
    see("Turn changes", hold=0.3)
    scene("Ctrl+K", "find any thread, command or word")
    keys("ctrl+k")
    see("Threads and commands", hold=0.1)
    text("resilver")
    see("▎.*ZFS mirrors.*resilver", hold=0.9)
    scene("Enter", "straight to where it was said")
    keys("Return")
    see("Find +1 of 1", "A resilver only reads", hold=1.6)
    keys("Escape", after=0.2)
    keys("Escape", after=0.4)
    see("s settle", "Tab write", hold=0.1)
    scene("S", "done with this one")
    keys("s")
    see("3 settled", "\\^Z undoes", hold=1.0)
    scene("Ctrl+Z", "or not")
    keys("ctrl+z")
    see("2 settled", "ZFS mirrors", hold=1.1)
    scene("Ctrl+Q", "the agents go on without you")
    keys("ctrl+q", after=1.3)


def captions(begin, end, width, height):
    """Subtitles for the strip below the terminal."""
    def at(seconds):
        seconds = max(0, seconds)
        return f"{int(seconds // 3600)}:{int(seconds // 60 % 60):02}:{seconds % 60:05.2f}"
    lines = ["[Script Info]", "ScriptType: v4.00+", f"PlayResX: {width}", f"PlayResY: {height + STRIP}", "[V4+ Styles]",
        "Format: Name, Fontname, Fontsize, PrimaryColour, OutlineColour, BackColour, Bold, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV",
        f"Style: K,{FONT},20,&H00B3A59B,&H00000000,&H00000000,0,1,0,0,5,0,0,0", "[Events]",
        "Format: Layer, Start, End, Style, Text"]
    for index, (when, key, words) in enumerate(said):
        until = min(said[index + 1][0] if index + 1 < len(said) else end, when + 3.2)
        lines.append(f"Dialogue: 0,{at(when - begin)},{at(until - begin)},K,{{\\pos({width // 2},{height + STRIP // 2})\\b1\\c&HF4EFEC&}}{key}{{\\b0\\c&HB3A59B&}}   {words}")
    return "\n".join(lines) + "\n"


def film():
    global screen
    start("Xvfb", ENV["DISPLAY"], "-screen", "0", "1700x1100x24")
    time.sleep(1)
    # The keyboard has the umlauts of the sentence.
    sp.run(["setxkbmap", "de"], env=ENV)
    settings = (HOME / f".config/{COMMAND}/settings.json").read_text()
    screen = Screen(120, 40)
    window = Window(120, 40, SIZE)
    prepare()
    window.close()
    # Whatever a key changed by mistake is taken back.
    (HOME / f".config/{COMMAND}/settings.json").write_text(settings)
    window = Window(120, 40, SIZE)
    width, height = window.width // 2 * 2, window.height // 2 * 2
    raw = OUT / "raw.mkv"
    log = open(OUT / "ffmpeg.log", "w")
    camera = start("ffmpeg", "-y", "-f", "x11grab", "-draw_mouse", "0", "-framerate", "30", "-video_size", f"{width}x{height}",
        "-i", ENV["DISPLAY"], "-c:v", "libx264", "-preset", "ultrafast", "-qp", "0", str(raw), stderr=log, stdin=sp.PIPE)
    begin = None
    while begin is None:
        time.sleep(0.1)
        found = re.search(r"start: (\d+\.\d+)", (OUT / "ffmpeg.log").read_text())
        begin = float(found[1]) if found else None
    story(window)
    end = time.time()
    camera.communicate(b"q")
    (OUT / "captions.ass").write_text(captions(begin, end, width, height))
    (OUT / "marks.json").write_text(json.dumps([[round(when - begin, 2), key, words] for when, key, words in said], indent=0, ensure_ascii=False))
    window.close()
    sp.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(raw), "-vf", f"pad=iw:ih+{STRIP}:0:0:0x242933,ass={OUT}/captions.ass", "-c:v", "libx264", "-preset", "slow",
        "-crf", "21", "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(OUT / f"{COMMAND}.mp4")], check=True)
    raw.unlink()


def pictures():
    """Five at 80x24, of a terminal somebody has beside other windows."""
    global screen
    sp.run(["node", str(HERE / "seed.ts"), "later", str(HOME), SERVER], env=ENV, check=True, stdout=sp.DEVNULL)
    screen = Screen(80, 24)
    screen.name = "the small pictures"
    window = Window(80, 24, SIZE)
    text(COMMAND, pace=20)
    keys("Return")
    see("Add keyboard control .*Pending Approval", without=("connecting",), hold=1)
    window.picture("80x24-1-threads")
    keys("ctrl+g")
    see("Run this command", "reporter=dot", hold=1)
    window.picture("80x24-2-approval")
    keys("Escape Escape", after=0.4)
    keys("ctrl+k", after=0.4)
    text("score", pace=20)
    see("Threads and commands", "❯ score", "Fix the flaky", without=("\uf00c Fix the flaky",), hold=0.8)
    window.picture("80x24-3-search")
    keys("Escape", after=0.4)
    keys("ctrl+k", after=0.4)
    text("restzeit", pace=20)
    see("▎.*Restzeit", hold=0.5)
    keys("Return")
    see("31 Tests sind", hold=0.8)
    keys("Escape", after=0.6)
    window.picture("80x24-4-conversation")
    keys("ctrl+d")
    see("MainDisplay.tsx", "match.swapped", hold=0.8)
    window.picture("80x24-5-changes")
    keys("ctrl+q", after=1)
    window.close()


def sheet():
    """One frame of every scene, taken just before the next one begins."""
    marks = json.loads((OUT / "marks.json").read_text())
    folder = OUT / "scenes"
    folder.mkdir()
    for index, (when, *_) in enumerate(marks):
        until = marks[index + 1][0] - 0.15 if index + 1 < len(marks) else when + 1
        sp.run(["ffmpeg", "-loglevel", "error", "-ss", str(until), "-i", str(OUT / f"{COMMAND}.mp4"), "-frames:v", "1", str(folder / f"{index:02}.png")], check=True)
    sp.run(["montage", *map(str, sorted(folder.glob("*.png"))), "-tile", "3x", "-geometry", "700x+5+5", "-background", "#888", str(OUT / "scenes.jpg")], check=True)
    for each in folder.iterdir():
        each.unlink()
    folder.rmdir()


try:
    OUT.mkdir(parents=True, exist_ok=True)
    film()
    sheet()
    pictures()
finally:
    for each in reversed(running):
        if each.poll() is None:
            each.send_signal(signal.SIGTERM)
