import { config } from './config.js';
import { createApp, createRequestHandler } from './router.js';

const server = createApp();

if (!process.env.VERCEL) {
  server.listen(config.port, config.host, () => {
    console.log(
      `Lost & Found Detective running at http://${config.host}:${config.port} (Gemini API: ${
        config.geminiApiKey ? 'LIVE' : 'DEMO/FALLBACK'
      })`
    );
  });
}

export default createRequestHandler();
