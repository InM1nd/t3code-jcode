<p align="center">
  <img src="./readme/tandem-icon.png" width="96" height="96" alt="Tandem app icon" />
</p>

<h1 align="center">Tandem</h1>

<p align="center">A desktop control room for coding agents, with a project board and a multi-agent workflow on top.</p>

<p align="center">
  <a href="https://github.com/InM1nd/tandem/releases/latest"><strong>Download</strong></a> ·
  <a href="#features">Features</a> ·
  <a href="#run-from-source">Run from source</a> ·
  <a href="../docs/README.md">Docs</a>
</p>

<p align="center">
  <img src="./readme/tandem-chat.png" width="100%" alt="Tandem: a finished agent thread with threads grouped by project in the sidebar" />
</p>

> [!NOTE]
> Tandem is an **unofficial** fork based on the [T3 Code](https://github.com/pingdotgg/t3code) source code. It is not affiliated with, endorsed by, or maintained by T3 Tools, Inc.

Tandem runs coding agents on your machine (Claude Code, Codex, Cursor, OpenCode, Jcode, and any ACP agent) and gives them one fast interface. On top of the upstream app it adds a shared project board, work modes, a "Megathread" that splits a feature across worker threads, and a setup for running agents on a second, bigger machine.

## Features

### Project board

<img src="./readme/tandem-board.png" width="100%" alt="Project board with cards in backlog, in progress, in review, and done" />

Every project has a board shared by all of its threads. **Start** on a card hands the agent the card's brief and latest handoff, moves it to in progress, and the agent records a handoff and moves it to review when it is done. Handoffs remember which files they relied on, so the next agent is told to re-read anything that changed. Agents read and update the board through MCP tools. [More](../docs/user/project-board.md)

### Work modes and Megathread

<img src="./readme/tandem-workers.png" width="100%" alt="Megathread Workers tab" />

Each chat has a work mode: **Build**, **Plan**, **Debug**, or **Megathread**. A megathread is the boss of one feature: it splits it into board cards, gives each card to a worker subthread with its own worktree and model, reviews and merges the branches, and runs the final checks. Lean, Standard, and Thorough profiles set how much reviewing you pay for. Nothing is delegated until you approve the plan. [More](../docs/user/work-modes.md)

### Mac + PC hybrid

Link a second machine (a Linux or WSL box over Tailscale) and run heavy work there: builds, test suites, parallel workers. A thread on the worker machine shows the primary machine's board, **Start** asks which machine runs the card, and the Dev servers page and preview browser open URLs on the right machine.

### Dev servers and local domains

<img src="./readme/tandem-ports.png" width="100%" alt="Dev servers page listing local ports and their owning threads" />

**Ports** in the sidebar lists every local dev server and the thread that owns it. Publish one as `shop.localhost` so it keeps a stable name across restarts. Agents are told which ports other threads are using, so they stop fighting over `:3000`. [More](../docs/user/local-development-domains.md)

### Smaller things

- **Jcode provider**, with model routing and a picked backend that sticks. [More](../docs/user/providers-jcode.md)
- **Claude MCP on demand**: sessions start with only the MCP servers the project actually uses, and the agent turns on others when needed. [More](../docs/user/claude-mcp-on-demand.md)
- **Obscura preview browser**: server browser tabs run on a headless browser built for agents, with Chromium as the fallback.
- **True cost and limits**: provider-reported tokens under each answer and provider usage limits.
- **Sidebar grouped by project**, a floating companion, and Tandem's own palettes.

## Install

Download the latest `.dmg` from [Releases](https://github.com/InM1nd/tandem/releases/latest). Builds are macOS arm64 only for now.

Builds are signed with a self-signed certificate and are not notarized, so the first launch needs **right-click → Open**. After that, Tandem updates itself from this repository's releases (**Settings → Updates**).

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

Tandem tracks upstream `pingdotgg/t3code` and pulls its changes regularly. Fork code lives in fork-owned files so those pulls stay painless; see [fork isolation](../docs/fork/isolation.md). Everything not listed above, including the providers, remote access, and mobile support, comes from upstream.

## License

Source code is [MIT](../LICENSE), like upstream. The T3 Code name and logos belong to T3 Tools, Inc. and are not used for this project; see [TRADEMARK.md](../TRADEMARK.md).
