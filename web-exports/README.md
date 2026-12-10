# AirZk — zkvm.host web exports

This package contains the saved marketing and boot-sequence terminal exports,
with a shared runtime. The marketing site is a client-rendered app with
in-page navigation. The boot-sequence terminal is an interactive simulation.

## Run the included build

Use Node.js 22.13 or later, then run these commands from this directory.

```bash
npm start
```

Open http://127.0.0.1:3000 for marketing and
http://127.0.0.1:3000/terminal/ for the boot-sequence demo. If the main Next.js
terminal is already using port 3000, use `PORT=3001 npm start`.

## Rebuild from source

```bash
npm ci
npm run build
npm start
```

The server stores contact submissions and browser-session preferences in
`data/web.sqlite`. Set `AIRZK_WEB_DATA_DIR` to use another directory. Contact
submissions are stored locally. The runtime listens on loopback by default.

The `../terminal/` project is the separate Next.js terminal with the local proof
and MCP APIs. See the [root README](../README.md) for its commands and the
instructions for the Rust CLI and Sepolia settlement path.

## Verification

The production builds passed from the npm lockfiles. Headless Chromium
exercised marketing navigation, reload and browser history, contact submission
and reload, and the terminal GCD, tamper-rejection demo and Halt flows.
A mobile viewport also passed the menu and terminal launch checks.

HTTP regression tests covered session isolation, oversized requests, idempotent
contact creation, and SQLite persistence across server restarts. The separate
Next.js terminal passed its production build, TypeScript checks, and core and
API suites with the release Rust CLI. These tests used local services.
