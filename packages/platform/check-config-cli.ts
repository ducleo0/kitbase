import { text } from 'node:stream/consumers';
import { checkConfigText } from './check-config.js';

// Usage (inside the image): `check-config < kitbase.env`. Exit 0 only when
// every setting is valid; the output never contains a value.
const result = checkConfigText(await text(process.stdin));
(result.ok ? console.log : console.error)(result.message);
process.exitCode = result.ok ? 0 : 1;
