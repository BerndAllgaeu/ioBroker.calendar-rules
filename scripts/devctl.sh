#!/bin/sh
# Hilfsskript fuer die Podman-Testinstanz (Container cr-test): scripts/devctl.sh state calendar-rules.0.status.summary
exec podman exec cr-test sh -c "cd /adapter/.dev-server/default && node node_modules/iobroker.js-controller/iobroker.js $*"
