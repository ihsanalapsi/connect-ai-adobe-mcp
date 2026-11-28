# Security

Connect AI for Adobe runs on your own computer and drives Adobe apps there, so security reports matter to us.

## Reporting a problem

Email **security@ihsanalapsi.dev** with what you found, how to reproduce it, and what an attacker could do with it. Please do not open a public issue for a security problem.

We reply within a few days, fix confirmed problems as fast as we can, and credit you in the release notes if you wish.

## What is in scope

- The MCP server (`src/`), the extension inside the Adobe apps (`panel/`, `hosts/`), the installer (`src/cli/`), and the Claude Desktop and Claude Code packages built from this repository.
- How the server and the extension log in to each other, the free-script approval and check, read-only mode, the files the bridge writes (`~/.connect-ai-adobe-mcp`).

## How the bridge protects you

See the **Safety** section of the [README](README.md). In short: everything stays on the computer, the pairing token never crosses the connection, free scripts need your approval, a failed batch is taken back, and the saved file is copied aside before the first change.
