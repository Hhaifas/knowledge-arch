import { serve } from '@hono/node-server';
import { createApp } from './app.ts';
import { loadEnv } from './env.ts';

const env = loadEnv();
const app = createApp(env);

serve({ fetch: app.fetch, port: env.API_PORT }, (info) => {
  console.log(`API berjalan di http://localhost:${info.port} (health: /health)`);
});
