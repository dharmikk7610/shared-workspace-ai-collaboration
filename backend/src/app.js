import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import { env } from './config/env.js';
import { prisma } from './config/prisma.js';
import api from './routes/index.js';
import { apiLimiter } from './middleware/rateLimit.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { describeProvider } from './services/ai/providers.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(helmet());
  app.use(
    cors({
      origin(origin, cb) {
        // Allow same-origin / server-to-server requests (no Origin header) and configured clients.
        if (!origin || env.clientUrls.includes(origin)) return cb(null, true);
        return cb(null, false);
      },
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '200kb' }));
  if (!env.isProd && process.env.LOG_REQUESTS !== 'false') app.use(morgan('dev'));

  app.get('/api/health', async (_req, res) => {
    let database = 'up';
    try {
      await prisma.$queryRaw`SELECT 1`;
    } catch {
      database = 'down';
    }
    const ai = describeProvider();
    res.json({
      status: 'ok',
      database,
      collaboration: `ws://localhost:${env.collabPort}`,
      ai: { provider: ai.name, model: ai.model },
    });
  });

  app.use('/api', apiLimiter, api);
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
