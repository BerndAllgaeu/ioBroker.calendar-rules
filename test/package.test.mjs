import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tests } from '@iobroker/testing';

// Prueft package.json, io-package.json und Dateien nach den ioBroker-Vorgaben.
tests.packageFiles(path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));
