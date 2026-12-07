import { copyFile, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const outputDirectory = path.resolve(scriptDirectory, '../dist/offline');
const offlineEntry = path.join(outputDirectory, 'offline.html');
const capacitorEntry = path.join(outputDirectory, 'index.html');

await copyFile(offlineEntry, capacitorEntry);
await rm(offlineEntry);
