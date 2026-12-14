// npm run start:demo — сервер в демо-режиме с тестовой организацией demo-org.
// Ссылка организатора печатается ниже. Токен публичный и даёт доступ только к [ТЕСТ]-заявкам.
import { spawn } from 'node:child_process';
const token = process.env.DEMO_ORG_TOKEN ?? 'demo-jury-juz40-test-org-2026';
const port = process.env.PORT ?? '8787';
console.log(`ДЕМО: ссылка организатора для жюри: http://localhost:${port}/app#/org/${token}`);
const p = spawn('npm', ['start'], { stdio: 'inherit', shell: true, env: { ...process.env, DEMO_MODE: '1', DEMO_ORG_TOKEN: token } });
p.on('exit', (c) => process.exit(c ?? 0));
