# НЕ проверялось в этой сборке (Docker в среде разработки не было). Проверьте перед использованием.
FROM node:22-slim
# Node 22.13+ нужен для встроенного SQLite (node:sqlite)
WORKDIR /app
COPY package*.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# По умолчанию боевая сборка без тестовых записей. DEMO_MODE=1 (render.demo.yaml или --build-arg DEMO_MODE=1) добавляет записи [ТЕСТ] для жюри.
ARG DEMO_MODE=0
ENV DEMO_MODE=$DEMO_MODE
ENV DEMO_ORG_TOKEN=demo-jury-juz40-test-org-2026
RUN npm run build
ENV NODE_ENV=production PORT=8787 DB_FILE=/data/app.db ORGS_FILE=/data/orgs.json BACKUP_DIR=/data/backups
VOLUME /data
EXPOSE 8787
CMD ["npm", "start"]
