// npm run build:demo — сборка для показа жюри: настоящие данные + тестовые записи [ТЕСТ] из data/demo.
// Работает одинаково на Windows, macOS и Linux (без cross-env).
import { execSync } from 'node:child_process';
process.env.DEMO_MODE = '1';
for (const cmd of ['npm run build', 'npm run check:dist']) execSync(cmd, { stdio: 'inherit', env: process.env });
