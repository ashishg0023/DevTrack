#!/usr/bin/env node
/**
 * Starts a local MongoDB instance for development.
 *
 * Used when no Atlas connection is available: the data lives in a repo-local
 * directory (backend/.data/mongo) so nothing outside the project is touched.
 * Safe to run repeatedly — it exits early when something already listens on the port.
 */
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const net = require('net');
const path = require('path');

const PORT = Number(process.env.MONGO_PORT || 27017);
const DB_PATH = path.resolve(process.env.MONGO_DB_PATH || path.join(__dirname, '..', '.data', 'mongo'));

const isPortOpen = () => new Promise((resolve) => {
  const socket = net.connect({ host: '127.0.0.1', port: PORT });
  socket.setTimeout(1000);
  socket.once('connect', () => {
    socket.destroy();
    resolve(true);
  });
  socket.once('timeout', () => {
    socket.destroy();
    resolve(false);
  });
  socket.once('error', () => resolve(false));
});

const resolveMongodPath = () => {
  if (process.env.MONGOD_PATH) return process.env.MONGOD_PATH;

  const onPath = spawnSync('mongod', ['--version'], { stdio: 'ignore' });
  if (!onPath.error) return 'mongod';

  const versioned = [];
  if (process.platform === 'win32') {
    const root = 'C:\\Program Files\\MongoDB\\Server';
    if (fs.existsSync(root)) {
      for (const version of fs.readdirSync(root).sort().reverse()) {
        versioned.push(path.join(root, version, 'bin', 'mongod.exe'));
      }
    }
  } else {
    versioned.push('/usr/local/bin/mongod', '/opt/homebrew/bin/mongod', '/usr/bin/mongod');
  }

  return versioned.find((candidate) => fs.existsSync(candidate)) || null;
};

const waitForPort = async (timeoutMs) => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await isPortOpen()) return true;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return false;
};

(async () => {
  if (await isPortOpen()) {
    console.log(`MongoDB already listening on 127.0.0.1:${PORT}`);
    return;
  }

  const mongodPath = resolveMongodPath();
  if (!mongodPath) {
    console.error('mongod not found. Install MongoDB or set MONGOD_PATH, then retry.');
    process.exit(1);
  }

  fs.mkdirSync(DB_PATH, { recursive: true });

  const child = spawn(
    mongodPath,
    ['--dbpath', DB_PATH, '--port', String(PORT), '--bind_ip', '127.0.0.1'],
    { detached: true, stdio: 'ignore', windowsHide: true },
  );
  child.unref();

  if (await waitForPort(20000)) {
    console.log(`MongoDB started on 127.0.0.1:${PORT} (dbpath: ${DB_PATH})`);
    return;
  }

  console.error(`MongoDB did not start on port ${PORT}. Check the dbpath: ${DB_PATH}`);
  process.exit(1);
})();
