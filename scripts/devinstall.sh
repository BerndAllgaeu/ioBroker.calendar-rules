#!/bin/sh
# Baut und installiert den aktuellen Stand in die Testinstanz (Container cr-test) und startet die Instanz neu.
set -e
cd "$(dirname "$0")/.."
podman exec cr-test sh -c 'cd /adapter && npm run build >/dev/null 2>&1 && rm -f /tmp/iobroker.calendar-rules-*.tgz && npm pack --pack-destination /tmp >/dev/null && cd .dev-server/default && node node_modules/iobroker.js-controller/iobroker.js url /tmp/iobroker.calendar-rules-*.tgz --debug 2>&1 | tail -3'
