import app from './dist/index.js';

const actualApp = app.app || app;

export { actualApp as app };
export default actualApp;
