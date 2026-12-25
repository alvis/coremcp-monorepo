# Core MCP website design

The site lives in `website/` and runs on Docusaurus. This file records what the design is for and the rules that keep it consistent.

## What the site says

Core MCP is fluent in every MCP. It speaks all five versions of the protocol, as a server and as a client, so it can stand between any agent and any server.

A visitor should leave the homepage knowing three things:

1. The July 2026 version dropped sessions, and most clients have not moved yet.
2. Core MCP serves both kinds of client from any copy of a server, and carries questions between versions.
3. Every part can be changed: handlers, sign-in, storage and connections.

Rules for claims:

- Back every number with a test run or with the code, and put the date of the run next to it. The demo replays recorded calls from `website/src/features/home/data/recordings.json`.
- The count of clients on the homepage and the table on the protocol versions page go together. Check them again, and update the date in both, before each larger change to the site.
- Compare kinds of tools, such as a pass-through proxy. Never attack a named project.
- Say who should pick something else. The "You may not need it" section stays.

## Voice

Write short sentences in plain words. Say "question" before "elicitation", and mention the protocol's own term once so that search finds it. Avoid slogans that a competitor could also use.

## Pages

| Page            | Job                                                 |
| --------------- | --------------------------------------------------- |
| Homepage        | Explain the problem, prove the claim, show the code |
| Docs: Start     | What Core MCP is, and a first server                |
| Docs: Guides    | One task per page                                   |
| Docs: Reference | What each protocol version supports                 |

## Look

### Colors

| Token      | Value     | Use                                  |
| ---------- | --------- | ------------------------------------ |
| `--ink`    | `#0c182b` | Outlines, night sky, code background |
| `--navy`   | `#142844` | Text on light, dark sections         |
| `--blue`   | `#2b609e` | Sections, focus on light             |
| `--steel`  | `#406f97` | Shapes in the art                    |
| `--mist`   | `#8fb0cc` | Quiet text on dark                   |
| `--sky`    | `#a9cae6` | Daytime sky, table headers           |
| `--cream`  | `#f6ecd6` | Page background, text on dark        |
| `--white`  | `#fffaf0` | Cards                                |
| `--orange` | `#fe9a22` | Main action, face, focus on dark     |
| `--yellow` | `#f2b41b` | Sun, highlighted cards               |

Orange and yellow are backgrounds for navy text. On cream they are too light to be text.

### Type

Ioskeley Mono is used everywhere, in weights 400, 500, 700 and 900. The files in `website/src/css/fonts/` hold only the characters the site needs. Add characters there before using new ones, such as another language. The license is next to them.

### Art

- Grainy printed illustrations with thick ink outlines, in the palette above.
- The Core MCP character is the logo with eyes. Each client version has its own character, and its shape and color never change.
- The eyes are drawn by the page over the picture so that they can blink. Any picture used with `Character` must leave them out, and needs a tiny copy in `website/src/assets/placeholders/`, so that the eyes never show without a body.
- Decorative pictures have an empty `alt`. A picture that carries meaning describes it.

### Edges between sections

Sections never meet at a straight line. A drawn landscape joins them: hills, clouds, waves, mountains, dunes, a town or a forest. `Edge` holds one picture for each pair of colors. A new pair needs a new picture whose top and bottom rows are exactly the two section colors.

### Finding your way

- The navigation lies over the picture at the top. Further down it follows as a slim bar with a rounded ink outline, so that it never draws a straight line across the page.
- On a wide screen the docs menu and the headings of the page stay in view on both sides of the text.
- On a phone the text of a docs page starts on the first screen. The picture is left out, and the other pages wait behind one button.

### Motion

Motion explains something or gives the characters life: a blink, a message riding the cable, steps appearing in order. All of it stops when the visitor asks for reduced motion.

## Code

| Path                                | Holds                                                     |
| ----------------------------------- | --------------------------------------------------------- |
| `website/docs/`                     | Docs pages, listed in `website/sidebars.ts`               |
| `website/src/features/home/`        | Homepage sections and their data                          |
| `website/src/components/primitives` | `Button`, `Character` and `Edge`                          |
| `website/src/theme/`                | The parts of the Docusaurus theme that this site replaces |
| `website/src/css/custom.css`        | Tokens, base styles and code blocks                       |

Docusaurus puts its own styles in cascade layers, so the site's styles win without extra specificity. This only works while the `browserslist` in `website/package.json` keeps to browsers that support layers. After changing it, delete `website/node_modules/.cache` and `website/.docusaurus`, or the old result is served again.

## Before publishing a change

- `pnpm website:build` passes. It fails on broken links and anchors.
- `pnpm --filter coremcp-website typecheck` passes.
- The page works at 390, 768, 1024 and 1440 pixels, with no sideways scrolling.
- Every control works from the keyboard and shows its focus.
