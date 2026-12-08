import { createRequestHandler } from '../src/router.js';

const handler = createRequestHandler();

export default function vercelHandler(req, res) {
  return handler(req, res);
}
