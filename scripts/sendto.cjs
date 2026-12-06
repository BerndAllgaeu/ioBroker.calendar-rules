// sendTo an calendar-rules.0 in der Testinstanz (als Wegwerf-Adapter cr-tester): scripts/devsend.sh <command> '<json>'
const path = '/adapter/.dev-server/default/node_modules/';
const utils = require(path + '@iobroker/adapter-core');
const [, , cmd, msg] = process.argv;
const a = new utils.Adapter({ name: 'cr-tester', instance: 0, config: {} });
a.on('ready', () => {
    a.sendTo('calendar-rules.0', cmd, JSON.parse(msg || '{}'), res => { console.log(JSON.stringify(res, null, 1).slice(0, 3000)); a.terminate ? a.terminate(0) : process.exit(0); });
});
setTimeout(() => { console.error('Zeitueberschreitung'); process.exit(2); }, 20000);
