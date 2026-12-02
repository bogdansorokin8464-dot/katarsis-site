// Локальный предпросмотр сайта: npm start. Виртуальный стол включён по умолчанию (VTT=0 отключает).
import { createSiteServer } from '../server/site-server.mjs';

const { listen } = createSiteServer();
await listen(Number(process.env.PORT) || 3000);
