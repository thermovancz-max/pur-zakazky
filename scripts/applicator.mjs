// Run interactively on the administrator's device. Never commit or log the output.
import { randomBytes, createHash, randomUUID } from 'node:crypto';
const name = process.argv.slice(2).join(' ').trim();
if (!name || name.length > 100) throw Error('Zadejte jméno pracovníka jako argument.');
const token = randomBytes(32).toString('base64url');
if (!process.stdout.isTTY) throw Error('Spusťte v soukromém terminálu bez přesměrování výstupu.');
const digest = createHash('sha256').update(token).digest('hex');
console.log('Osobní kód pro pracovníka (zobrazí se jen nyní)\n' + token);
console.log('Do pole PUR_APPLICATORS přidejte tento záznam\n' + JSON.stringify({ id: randomUUID(), name, digest }));
