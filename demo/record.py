#!/usr/bin/env python3
"""Record a real terminal session into a timed JSON transcript.

Runs bash inside a pty, types each line of a script character by character (so
the recording contains the keystrokes, not just the result), and saves every
byte the terminal emitted with a timestamp.

    python3 demo/record.py demo/session.txt demo/session.json

Script directives, one per line:
    # …              comment, ignored
    ~wait 1.5        pause, so the viewer can read the last output
    ~expect <text>   wait until the terminal has printed <text>
    ~type <text>     type <text> + Enter but do NOT wait for a shell prompt
                     (for answering a program's own prompt)
    ~hide / ~show    stop / restart recording
    anything else is typed, then Enter, and the recorder waits for the shell
    prompt to come back — so a command is never typed into a running program.
"""
import errno
import json
import re
import os
import pty
import select
import struct
import sys
import termios
import time
import fcntl

COLS, ROWS = 96, 26
CHAR_DELAY = 0.032       # seconds between keystrokes
IDLE_AFTER_ENTER = 0.30  # output is "done" after this long with no bytes
MAX_WAIT = 90.0
PROMPT_TAIL = "$ "       # what PS1 ends with, once colour is stripped
ANSI = re.compile(r"\x1b\[[0-9;?]*[A-Za-z]|\x1b\][^\x07]*\x07|[\x00-\x08\x0b\x0c\x0e-\x1f]")


def set_size(fd, rows, cols):
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))


def main(script_path, out_path):
    lines = open(script_path, encoding="utf-8").read().splitlines()

    demo_bin = os.path.join(os.path.dirname(os.path.abspath(script_path)), "bin")
    env = dict(os.environ)
    env["PATH"] = demo_bin + os.pathsep + env.get("PATH", "")
    env.update({
        "TERM": "xterm-256color",
        "PS1": r"\[\e[38;5;75m\]~/keys\[\e[0m\] \[\e[38;5;114m\]$\[\e[0m\] ",
        "PS2": "> ",
        "INPUTRC": "/dev/null",
        "CLAWKEY_FORCE_COLOR": "1",
        "LANG": "en_US.UTF-8",
        "HISTFILE": "/dev/null",
    })

    pid, fd = pty.fork()
    if pid == 0:
        os.execvpe("bash", ["bash", "--norc", "--noprofile", "-i"], env)

    set_size(fd, ROWS, COLS)
    events = []
    start = time.time()
    recording = False
    plain = [""]  # ANSI-stripped tail of everything the terminal printed

    def drain(idle=IDLE_AFTER_ENTER, limit=MAX_WAIT, tick=0.05):
        """Read until the terminal has been quiet for `idle` seconds."""
        nonlocal events
        last = time.time()
        deadline = last + limit
        while time.time() < deadline:
            ready, _, _ = select.select([fd], [], [], tick)
            if ready:
                try:
                    data = os.read(fd, 65536)
                except OSError as err:
                    if err.errno in (errno.EIO, errno.EBADF):
                        return False
                    raise
                if not data:
                    return False
                text = data.decode("utf-8", "replace")
                if recording:
                    events.append([round(time.time() - start, 3), text])
                plain[0] = (plain[0] + ANSI.sub("", text))[-4000:]
                last = time.time()
                continue
            if time.time() - last >= idle:
                return True
        return True

    def send(text):
        os.write(fd, text.encode("utf-8"))

    def wait_for(predicate, limit=MAX_WAIT, idle=0.05):
        """Drain until `predicate(tail)` is true (or we run out of patience)."""
        deadline = time.time() + limit
        while time.time() < deadline:
            if predicate(plain[0]):
                return True
            if not drain(idle=idle, limit=0.4):
                return False
        return predicate(plain[0])

    def type_line(text, wait_prompt=True):
        for ch in text:
            send(ch)
            if not drain(idle=0.012, limit=1.0, tick=0.006):
                return False
            time.sleep(CHAR_DELAY)
        plain[0] = ""
        send("\r")
        if not wait_prompt:
            return drain()
        # The command is finished when PS1 is back at the end of the output.
        alive = wait_for(lambda tail: tail.rstrip(" ").endswith("$") or tail.endswith(PROMPT_TAIL))
        drain(idle=0.25, limit=5)
        return alive

    # Quiet the shell down before anything is recorded.
    drain(idle=0.4, limit=5)
    for setup in ["bind 'set enable-bracketed-paste off' 2>/dev/null", "clear"]:
        send(setup + "\r")
        drain(idle=0.3, limit=10)
    recording = True
    events = []
    start = time.time()
    send("\r")  # a fresh prompt, inside the recording this time
    drain(idle=0.3, limit=5)

    for raw in lines:
        line = raw.rstrip()
        if not line or line.lstrip().startswith("#"):
            continue
        if line.startswith("~expect "):
            needle = line[len("~expect "):]
            if not wait_for(lambda tail: needle in tail):
                print(f"warning: never saw {needle!r}", file=sys.stderr)
            continue
        if line.startswith("~type "):
            if not type_line(line[len("~type "):], wait_prompt=False):
                break
            continue
        if line.startswith("~wait"):
            seconds = float(line.split()[1])
            marker_start = time.time()
            while time.time() - marker_start < seconds:
                drain(idle=0.05, limit=0.2)
            if recording:
                events.append([round(time.time() - start, 3), ""])
            continue
        if line == "~hide":
            recording = False
            continue
        if line == "~show":
            recording = True
            start = time.time()
            events = []
            send("clear\r")
            drain(idle=0.3, limit=5)
            events = []
            start = time.time()
            continue
        if not type_line(line):
            break

    send("exit\r")
    drain(idle=0.3, limit=5)
    try:
        os.close(fd)
    except OSError:
        pass
    os.waitpid(pid, 0)

    with open(out_path, "w", encoding="utf-8") as handle:
        json.dump({"cols": COLS, "rows": ROWS, "events": events}, handle)
    span = events[-1][0] if events else 0
    print(f"recorded {len(events)} chunks over {span:.1f}s → {out_path}")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
