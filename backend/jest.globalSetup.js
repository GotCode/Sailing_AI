/**
 * Jest global setup: make sure the MongoDB binary used by mongodb-memory-server is
 * downloaded before tests run. Global setup has no timeout, so the one-time ~600 MB
 * download can't fail a test hook. Skipped when MONGODB_URI_TEST points at a real server.
 */
module.exports = async () => {
  if (process.env.MONGODB_URI_TEST) return;
  const { MongoMemoryServer } = require('mongodb-memory-server');
  const server = await MongoMemoryServer.create();
  await server.stop();
};
