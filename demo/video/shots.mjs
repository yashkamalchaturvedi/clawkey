// The two cuts. `from` is a second offset into demo/video/session.json, the
// transcript of a real shell session recorded against the real vault:
//
//    0.9s list   7.2s add   17.9s rotate   28.1s history
//   34.7s exec  48.9s doctor  57.0s rm
//
// Captions are burned in. demo/video/NARRATION.md has the same words timed,
// to record a voice over the top.

const explainer = [
  { kind: "card", seconds: 3,
    headline: "clawkey",
    sub: "API keys you can actually keep track of." },

  { kind: "terminal", from: 1.0, seconds: 5, chapter: "the vault",
    caption: "One folder, inside your 1Claw vault.",
    sub: "Five credentials. One of them is already overdue." },

  { kind: "terminal", from: 7.2, seconds: 7, chapter: "adding",
    caption: "Add one and the vault generates it.",
    sub: "The value is written straight to 1Claw. Nothing lands in a file." },

  { kind: "terminal", from: 17.9, seconds: 7, chapter: "rotating",
    caption: "Rotating makes the new value inside the vault.",
    sub: "It never travels to this machine, so it cannot leak from it." },

  { kind: "terminal", from: 28.1, seconds: 5, chapter: "versions",
    caption: "The old version is kept, not destroyed.",
    sub: "It stays readable until you retire it. That gap is your rollback." },

  { kind: "terminal", from: 34.7, seconds: 6, chapter: "using a key",
    caption: "Use a key without ever copying it.",
    sub: "It exists only in that one process's environment, and then it is gone." },

  { kind: "shot", image: "1claw-vault.png", seconds: 5, chapter: "in 1claw",
    caption: "This is the vault those commands wrote to.",
    sub: "A real 1Claw vault. clawkey is given one folder inside it, and no more." },

  { kind: "shot", image: "1claw-agent.png", seconds: 5, chapter: "in 1claw",
    caption: "And the identity it signs with.",
    sub: "One agent, made when you paired this machine. Last active four minutes ago." },

  { kind: "shot", image: "live-list.png", seconds: 5, chapter: "the dashboard",
    caption: "The same folder, in a browser.",
    sub: "Red is overdue. The counts on the left come from each rotation policy." },

  { kind: "shot", image: "live-activity.png", seconds: 4, chapter: "the dashboard",
    caption: "Nothing happens off-screen.",
    sub: "Every action names the 1Claw call it just made." },

  { kind: "terminal", from: 48.9, seconds: 5, chapter: "access",
    caption: "And exactly what this machine may reach.",
    sub: "One agent, one vault, one folder, one policy you approved by fingerprint." },

  { kind: "card", seconds: 3.5,
    headline: "clawkey",
    sub: "A personal API key manager on the 1Claw vault.",
    url: "github.com/yashkamalchaturvedi/clawkey" },
];

const trailer = [
  { kind: "card", seconds: 2.5,
    headline: "clawkey",
    sub: "How old is your Stripe key?" },

  { kind: "terminal", from: 1.0, seconds: 4.5, chapter: "one command",
    caption: "One command tells you." },

  { kind: "terminal", from: 17.9, seconds: 6, chapter: "rotate",
    caption: "One rotates it, inside the vault.",
    sub: "The new value never reaches your laptop." },

  { kind: "shot", image: "1claw-vault.png", seconds: 4, chapter: "in 1claw",
    caption: "Because that is where it lives." },

  { kind: "card", seconds: 3,
    headline: "clawkey",
    url: "github.com/yashkamalchaturvedi/clawkey" },
];

export default function pick(which) {
  if (which === "trailer") return { shots: trailer, out: "clawkey-trailer.mp4" };
  return { shots: explainer, out: "clawkey-explainer.mp4" };
}
