try { process.loadEnvFile(); } catch {}
import { createApp } from './app.ts';
createApp().listen(Number(process.env.PORT ?? 3001), () => console.log('API ready'));
