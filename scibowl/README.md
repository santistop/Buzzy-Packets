# Sci Bowl Reader

**Use it on one computer:** open `buzzyapp.html`, which has the whole app in one file. `index.html` is the same app split into files; it needs the rest of the unzipped folder beside it. After editing the split files, run `node build.js` to rebuild `buzzyapp.html`.

**Put it on the web (needed for phone buzzers and offline use):** upload everything in this folder to any static host. On GitHub Pages, put the files at the top of a repository and turn on Pages for that branch. When you publish an update, change `scibowl-v12` in `sw.js` to a new name.

Saved packets and results belong to the address you open it from. Use Settings > Backup to move them, for example from the local file to the web version.

| Folder | What it holds |
|---|---|
| `js/parser.js`, `js/richtext.js` | Reading packets, notation and pronunciation |
| `js/match.js`, `js/setup.js`, `js/buzzers.js` | Matches and phone buzzers |
| `js/home.js`, `js/review.js`, `js/reader.js`, `js/progress.js`, `js/settings.js` | The other screens |
| `js/room.js`, `js/relay.js`, `js/referee.js`, `js/answers.js` | Online play: connections and screens, rules, answer checking |
| `js/data.js`, `js/storage.js` | Saving, review schedule, backup |
| `vendor/` | PDF.js 4.10.38 (Apache 2.0), PeerJS 1.5.4 (MIT), qrcode-generator 2.0.4 (MIT) |
| `tests/` | Run `node tests/run.js` after changing the parser, `node tests/online.js` after changing online play |

## Packet JSON

```json
{ "format": "scibowl-packet", "version": 2,
  "meta": { "competition": "", "round": "", "source": "" },
  "questions": [ { "n": "1", "round": 1, "kind": "TOSS-UP", "category": "Chemistry", "subtopic": "Equilibrium",
    "type": "Short Answer", "question": "What is 10^{-8} ...", "answer": "..." } ] }
```

`kind` is `TOSS-UP` or `BONUS`. Raised text is `^{ }`, lowered text is `_{ }`. Multiple-choice options start on new lines with `W) `, `X) `, `Y) `, `Z) `.
