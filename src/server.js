const http = require('http');
const app = require('./app');
const config = require('./config/env');
const { connectDatabase } = require('./config/database');
const { initSocket } = require('./sockets/index');
const { runExpiryCheck } = require('./services/expiryService');

const server = http.createServer(app);
const expiryCheckIntervalMs = 60 * 1000;

initSocket(server);

connectDatabase().then(async () => {
  try {
    await runExpiryCheck();
  } catch (err) {
    console.error('Failed to remove expired requirements:', err.message);
  }
  const expiryCheck = setInterval(() => {
    runExpiryCheck().catch((err) => {
      console.error('Failed to remove expired requirements:', err.message);
    });
  }, expiryCheckIntervalMs);
  expiryCheck.unref();

  server.listen(config.port, () => {
    console.log(`OLC Backend running on port ${config.port} (${config.env})`);
  });
}).catch((err) => {
  console.error('Failed to start server:', err.message);
  process.exit(1);
});

module.exports = server;
