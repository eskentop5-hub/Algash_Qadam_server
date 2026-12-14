// npm run dev: сервер API (порт 8787) и Vite с горячей перезагрузкой (порт 5173).
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
const root = resolve(import.meta.dirname, '..');
const run = (args: string[]) => spawn(process.execPath, args, { cwd: root, stdio: 'inherit' });
run(['--import', 'tsx', 'server/index.ts']);
run([resolve(root, 'node_modules/vite/bin/vite.js')]);
