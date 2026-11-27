import { env } from './config/env.js';
import { prisma } from './config/prisma.js';
import { createApp } from './app.js';
import { startCollaborationServer, stopCollaborationServer } from './sockets/collaboration.js';
import { describeProvider } from './services/ai/providers.js';

async function main() {
  try {
    await prisma.$connect();
    console.log('[db] connected to PostgreSQL');
  } catch (err) {
    console.error('[db] cannot connect to PostgreSQL. Check DATABASE_URL in backend/.env and that the server is running.');
    console.error(err.message);
    process.exit(1);
  }

  await startCollaborationServer(env.collabPort);

  const app = createApp();
  const httpServer = app.listen(env.port, () => {
    const ai = describeProvider();
    console.log(`[api] REST API listening on http://localhost:${env.port}/api`);
    console.log(`[ai] provider: ${ai.name}${ai.model ? ` (${ai.model})` : ''}${ai.reason ? ` — ${ai.reason}` : ''}`);
  });

  let shuttingDown = false;
  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`\n[server] ${signal} received, persisting documents and shutting down...`);
    httpServer.close();
    try {
      await stopCollaborationServer();
    } catch (err) {
      console.error('[collab] error during shutdown:', err.message);
    }
    await prisma.$disconnect();
    process.exit(0);
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main();
