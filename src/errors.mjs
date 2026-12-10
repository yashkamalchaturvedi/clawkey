// Browser-safe: no Node built-ins, so the demo backend can run in a page.

export class ClawkeyError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = "ClawkeyError";
    this.status = status;
  }
}
