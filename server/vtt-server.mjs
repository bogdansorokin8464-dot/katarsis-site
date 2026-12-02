#!/usr/bin/env node
// Отдельный процесс виртуального стола: комнаты, синхронизация и файлы.
// По умолчанию порт 3100 (переопределяется PORT). Сайт целиком тоже доступен на этом адресе.
import { createSiteServer } from './site-server.mjs';

const { listen } = createSiteServer({ vtt: true });
await listen(Number(process.env.PORT) || 3100);
