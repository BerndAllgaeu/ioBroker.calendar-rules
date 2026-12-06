#!/bin/sh
# sendTo in der Testinstanz: scripts/devsend.sh previewAll   |   scripts/devsend.sh parseRule '{"text":"ganztägig"}'
cd "$(dirname "$0")/.."
podman cp scripts/sendto.cjs cr-test:/adapter/.dev-server/default/sendto.cjs
podman exec cr-test sh -c "cd /adapter/.dev-server/default && node node_modules/iobroker.js-controller/iobroker.js object set system.adapter.cr-tester.0 '{\"type\":\"instance\",\"common\":{\"name\":\"cr-tester\",\"enabled\":false,\"mode\":\"daemon\",\"loglevel\":\"info\",\"version\":\"0.0.1\"},\"native\":{}}' >/dev/null 2>&1; cd /adapter/.dev-server/default && node sendto.cjs \"$1\" '${2:-{}}'"
