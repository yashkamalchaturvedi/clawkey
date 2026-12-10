// A small terminal emulator: enough of xterm's behaviour to replay the bytes
// this CLI and bash actually emit (SGR colour, \r, \b, \n, erase, clear).

const PALETTE = {
  30: "#2e3440", 31: "#ff6b6b", 32: "#56d364", 33: "#e3b341", 34: "#6cb6ff",
  35: "#d2a8ff", 36: "#56d4dd", 37: "#c9d1d9", 39: "#c9d1d9",
  90: "#6e7681", 91: "#ff9492", 92: "#7ee787", 93: "#f0cc6a", 94: "#79c0ff",
  95: "#dbb7ff", 96: "#7cdcea", 97: "#f0f6fc",
};

// 256-colour cube, only the entries this demo uses.
function xterm256(n) {
  if (n < 16) return PALETTE[n < 8 ? 30 + n : 90 + (n - 8)] ?? "#c9d1d9";
  if (n >= 232) {
    const level = 8 + (n - 232) * 10;
    return `rgb(${level},${level},${level})`;
  }
  const i = n - 16;
  const steps = [0, 95, 135, 175, 215, 255];
  return `rgb(${steps[Math.floor(i / 36)]},${steps[Math.floor((i % 36) / 6)]},${steps[i % 6]})`;
}

const BLANK = () => ({ ch: " ", fg: null, bold: false, dim: false });

export class Terminal {
  constructor(cols = 96, rows = 30) {
    this.cols = cols;
    this.rows = rows;
    this.lines = [[]];
    this.row = 0;
    this.col = 0;
    this.style = { fg: null, bold: false, dim: false };
  }

  line(row = this.row) {
    while (this.lines.length <= row) this.lines.push([]);
    return this.lines[row];
  }

  put(ch) {
    const line = this.line();
    while (line.length < this.col) line.push(BLANK());
    line[this.col] = { ch, ...this.style };
    this.col += 1;
    if (this.col >= this.cols) {
      this.col = 0;
      this.row += 1;
      this.line();
    }
  }

  write(chunk) {
    for (let i = 0; i < chunk.length; i++) {
      const ch = chunk[i];
      if (ch === "\x1b") {
        i = this.escape(chunk, i);
        continue;
      }
      if (ch === "\n") {
        this.row += 1;
        this.line();
        continue;
      }
      if (ch === "\r") {
        this.col = 0;
        continue;
      }
      if (ch === "\b") {
        this.col = Math.max(0, this.col - 1);
        continue;
      }
      if (ch === "\x07") continue;
      if (ch === "\t") {
        const next = (Math.floor(this.col / 8) + 1) * 8;
        while (this.col < next) this.put(" ");
        continue;
      }
      if (ch < " " && ch !== " ") continue;
      this.put(ch);
    }
  }

  /** Handle one escape sequence starting at `start`; return the index to resume from. */
  escape(text, start) {
    const next = text[start + 1];
    if (next !== "[") {
      // Other introducers (OSC, charset…) — skip to a plausible end.
      if (next === "]") {
        const end = text.indexOf("\x07", start);
        return end === -1 ? text.length : end;
      }
      return start + 1;
    }
    let i = start + 2;
    let params = "";
    while (i < text.length && !/[A-Za-z]/.test(text[i])) params += text[i++];
    const final = text[i] ?? "";
    const nums = params
      .replace(/^\?/, "")
      .split(";")
      .map((p) => (p === "" ? null : Number(p)));

    switch (final) {
      case "m":
        this.sgr(nums);
        break;
      case "H":
      case "f":
        this.row = (nums[0] ?? 1) - 1;
        this.col = (nums[1] ?? 1) - 1;
        break;
      case "J":
        if ((nums[0] ?? 0) >= 2) {
          this.lines = [[]];
          this.row = 0;
          this.col = 0;
        } else {
          this.lines = this.lines.slice(0, this.row + 1);
          this.line().length = Math.min(this.line().length, this.col);
        }
        break;
      case "K": {
        const line = this.line();
        if ((nums[0] ?? 0) === 0) line.length = Math.min(line.length, this.col);
        else if (nums[0] === 1) for (let c = 0; c < this.col; c++) line[c] = BLANK();
        else line.length = 0;
        break;
      }
      case "A":
        this.row = Math.max(0, this.row - (nums[0] ?? 1));
        break;
      case "B":
        this.row += nums[0] ?? 1;
        break;
      case "C":
        this.col += nums[0] ?? 1;
        break;
      case "D":
        this.col = Math.max(0, this.col - (nums[0] ?? 1));
        break;
      case "G":
        this.col = (nums[0] ?? 1) - 1;
        break;
      default:
        break;
    }
    return i;
  }

  sgr(nums) {
    const codes = nums.length === 0 ? [0] : nums;
    for (let i = 0; i < codes.length; i++) {
      const code = codes[i] ?? 0;
      if (code === 0) this.style = { fg: null, bold: false, dim: false };
      else if (code === 1) this.style.bold = true;
      else if (code === 2) this.style.dim = true;
      else if (code === 22) {
        this.style.bold = false;
        this.style.dim = false;
      } else if (code === 39) this.style.fg = null;
      else if (code === 38 && codes[i + 1] === 5) {
        this.style.fg = xterm256(codes[i + 2] ?? 7);
        i += 2;
      } else if (PALETTE[code]) this.style.fg = PALETTE[code];
    }
  }

  /** The visible window: the last `rows` lines, as styled runs. */
  snapshot() {
    const window = this.lines.slice(Math.max(0, this.lines.length - this.rows));
    return window.map((line) => {
      const runs = [];
      for (const cell of line) {
        const last = runs[runs.length - 1];
        const key = `${cell.fg}|${cell.bold}|${cell.dim}`;
        if (last && last.key === key) last.text += cell.ch;
        else runs.push({ key, text: cell.ch, fg: cell.fg, bold: cell.bold, dim: cell.dim });
      }
      // Trailing blanks add nothing.
      while (runs.length && runs[runs.length - 1].text.trim() === "") runs.pop();
      return runs;
    });
  }
}
