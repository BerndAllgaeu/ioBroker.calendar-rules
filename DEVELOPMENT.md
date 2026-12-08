# Development

```bash
npm ci
npm run lint              # ESLint (@iobroker/eslint-config)
npm run check             # types
npm test                  # unit tests (TZ=Europe/Berlin)
npm run build             # build/ (adapter) and admin/ (React UI from src-admin/)
npm run test:package      # package / io-package checks (@iobroker/testing)
npm run test:integration  # real instance (downloads js-controller to /tmp, needs network)
```

Business logic lives in `src/lib/` without ioBroker dependencies; `src/main.ts` is the adapter shell.

## Local test instance (Podman)

`scripts/devctl.sh` runs ioBroker CLI commands in a container named `cr-test`, `scripts/devinstall.sh` builds and installs the current state there, `scripts/testserver.mjs` serves test calendars.

## Release

Describe the changes under `### **WORK IN PROGRESS**` in the README changelog (optionally add `common.news.NEXT` in `io-package.json` with all languages; do not push it without releasing, the package test rejects it), commit, then run

```bash
npm run release -- patch
```

The release script sets the version, creates commit and tag and pushes. CI publishes to npm (trusted publishing) and attaches the npm tarball to the GitHub release.

## Kommentare

Kommentare sind deutsch, mit Umlauten (nicht „ae/oe/ue“). Ältere Stellen werden angepasst, wenn die Datei ohnehin geändert wird.
