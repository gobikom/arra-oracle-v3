/**
 * Loaded by `bun test` before every run (bunfig.toml). Importing src/db opens
 * and migrates the default database, so point it and the threat log at a temp
 * folder. A database path exported in the developer's shell must not be used.
 */
import { afterAll } from 'bun:test';
import fs from 'fs';
import os from 'os';
import path from 'path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oracle-test-data-'));
delete process.env.ORACLE_DB_PATH;
process.env.ORACLE_DATA_DIR = dir;
process.env.ORACLE_THREAT_LOG_DIR = path.join(dir, 'security');

afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
