import { loadConfig } from '../config.js';
import { createPool } from '../db.js';
import { migrate } from '../migrate.js';

const db = createPool(loadConfig().databaseUrl);
await migrate(db, console.log);
await db.end();
console.log('migraciones al día');
