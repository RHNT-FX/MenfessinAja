import { handle as nodeHandle } from '@hono/node-server/vercel';
import app from './dist/index.js';

const actualApp = app.app || app;
const nodeHandler = nodeHandle(actualApp);

const hybridHandler = function (req, res) {
  if (res && typeof res.setHeader === 'function') {
    return nodeHandler(req, res);
  }
  return actualApp.fetch(req, res);
};

Object.assign(hybridHandler, actualApp);
hybridHandler.fetch = actualApp.fetch.bind(actualApp);

export { actualApp as app };
export default hybridHandler;
