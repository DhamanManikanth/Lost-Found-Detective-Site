import { config } from './src/config.js';
import { createApp, createRequestHandler } from './src/router.js';

if (!process.env.VERCEL) {
  const server = createApp();
  server.listen(config.port, config.host, () => {
    console.log(
      `Lost & Found Platform running at http://${config.host}:${config.port} (Gemini API: ${
        config.geminiApiKey ? 'LIVE' : 'FALLBACK'
      })`
    );
  });
}

export default createRequestHandler();
