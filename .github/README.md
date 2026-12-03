<p align="center">
  <img src="./readme/tandem-icon.png" width="96" height="96" alt="Tandem app icon" />
</p>

<h1 align="center">Tandem</h1>

<p align="center">Run coding agents, manage project work, and delegate to a second machine from one desktop app.</p>

<p align="center">
  <a href="https://github.com/InM1nd/tandem/releases/latest"><strong>Download</strong></a> ·
  <a href="#features">Features</a> ·
  <a href="#run-from-source">Run from source</a> ·
  <a href="../docs/user/README.md">T3 Code user guide</a>
</p>

<p align="center">
  <img src="./readme/tandem-chat.png" width="100%" alt="Tandem: a finished agent thread with threads grouped by project in the sidebar" />
</p>

> [!NOTE]
> Tandem is an **unofficial** fork based on the [T3 Code](https://github.com/pingdotgg/t3code) source code. It is not affiliated with, endorsed by, or maintained by T3 Tools, Inc.

Tandem runs coding agents on your machine (Claude Code, Codex, Cursor, OpenCode, Jcode, and any ACP agent) and gives them one fast interface. On top of the upstream app it adds a shared project board, work modes, a "Megathread" that splits a feature across worker threads, and a setup for running agents on a second, bigger machine.

## Features

### Project board

<img src="./readme/tandem-board.png" width="100%" alt="Project board next to a chat, with cards grouped by status from backlog to done" />

Every project has a board shared by all of its threads. **Start** on a card hands the agent the card's brief and latest handoff, moves it to in progress, and the agent records a handoff and moves it to review when it is done. Handoffs remember which files they relied on, so the next agent is told to re-read anything that changed. Agents read and update the board through MCP tools. [More](../docs/user/project-board.md)

If the project has a Tabula guide, card briefs can include the guide sections that cover their important files. [Tabula setup](../docs/user/project-board.md#project-guides-with-tabula)

### Work modes and Megathread

Choose **Build**, **Plan**, **Debug**, or **Megathread** in the composer. After you approve a Megathread plan, the coordinating agent assigns board cards to worker threads with their own worktrees and models, then reviews and integrates their changes on your feature branch. Lean, Standard, and Thorough profiles control how much review work it delegates. [Work modes guide](../docs/user/work-modes.md)

### Mac + PC hybrid

Link a second machine (a Linux or WSL box over Tailscale) and run builds, tests, and parallel workers there. A thread on the worker machine shows the primary machine's board, **Start** asks which machine runs the card, and the Dev servers page and preview browser open URLs on the right machine. [Remote access guide](../docs/user/remote-access.md)

Use the same Git `origin` for the project on both machines. If you linked this repository before it moved to `InM1nd/tandem`, update `origin` in both work checkouts and use `github.com/inm1nd/tandem` as the **Project key** in **Settings → Offload**.

### Dev servers and local domains

<img src="./readme/tandem-ports.png" width="100%" alt="Dev servers page listing local ports and their owning threads" />

**Ports** in the sidebar lists every local dev server and the thread that owns it. Publish one as `shop.localhost` so it keeps a stable name across restarts. Agents are told which ports other threads are using, so they stop fighting over `:3000`. [More](../docs/user/local-development-domains.md)

### Providers and diagnostics

- **Jcode provider**, with model routing and a picked backend that sticks. [More](../docs/user/providers-jcode.md)
- **Claude MCP on demand**: sessions start with only the MCP servers the project actually uses, and the agent turns on others when needed. [More](../docs/user/claude-mcp-on-demand.md)
- **Obscura preview browser**: server browser tabs run on a headless browser built for agents, with Chromium as the fallback.
- **Usage and cost**: see provider-reported tokens under each answer and track subscription limits. Optional Loadout and Cost Forensics reports explain Claude Code's starting context and the cost of recent sessions. [Setup](../docs/user/usage.md#claude-code-diagnostics-in-tandem)
- **Sidebar grouped by project**, a floating companion, and Tandem's own palettes.

## Install

Download the latest `.dmg` from [Releases](https://github.com/InM1nd/tandem/releases/latest). Builds are macOS arm64 only for now.

Open the DMG and drag **Tandem** to **Applications**. The build is self-signed and distributed without Apple notarization. If macOS blocks the first launch, try opening Tandem once, then use **System Settings → Privacy & Security → Open Anyway**. [Apple's opening instructions](https://support.apple.com/en-us/102445)

Use **Settings → Updates** to install subsequent releases from this repository.

Tandem keeps its data in `~/.t3-jcode`, separate from an official T3 Code install, so both can live side by side.

## Run from source

Install [Vite+](https://viteplus.dev/guide/), then:

```sh
git clone https://github.com/InM1nd/tandem.git
cd tandem
vp i
vp run dev
```

Open the pairing URL the dev runner prints. See [Development](../docs/operations/00_development.md) for details and [desktop releases](../docs/fork/desktop-releases.md) for building the app.

## Relationship to T3 Code

Tandem regularly incorporates updates from `pingdotgg/t3code`. See the [T3 Code user guide](../docs/user/README.md) for shared features and [fork isolation](../docs/fork/isolation.md) for Tandem's integration rules.

## License

Source code is [MIT](../LICENSE), like upstream. The T3 Code name and logos belong to T3 Tools, Inc. and are not used for this project; see [TRADEMARK.md](../TRADEMARK.md).
