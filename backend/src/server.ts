import express from 'express';
import mongoose from 'mongoose';
import cors from 'cors';
import morgan from 'morgan';
import dotenv from 'dotenv';

// Load environment variables
dotenv.config();

import authRoutes from './routes/auth';
import routeRoutes from './routes/routes';
import weatherRoutes from './routes/weather';
import notificationRoutes from './routes/notifications';
import polarRoutes from './routes/polars';
import { parseTrustProxy } from './config/trustProxy';
import { findConfigProblems } from './config/env';

const app = express();
const PORT = process.env.PORT || 3000;

// Trust proxy: tells Express how many reverse proxies sit in front of the app, so
// req.ip (used by the auth rate limiters) is the real client address rather than
// the proxy's. Default false for local development; set TRUST_PROXY=1 on Azure
// App Service. `true` is rejected because it lets clients spoof their IP.
app.set('trust proxy', parseTrustProxy(process.env.TRUST_PROXY));

// Middleware
app.use(cors());
app.use(morgan('combined'));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/routes', routeRoutes);
app.use('/api/weather', weatherRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/polars', polarRoutes);

// Health check endpoint
app.get('/api/health', (req, res) => {
  // Check MongoDB connection
  const isDbConnected = mongoose.connection.readyState === 1;

  res.json({
    status: isDbConnected ? 'healthy' : 'degraded',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    database: {
      connected: isDbConnected,
    },
  });
});

// Unknown API paths answer in JSON, like every other API error, so the app can show them
app.use('/api', (req, res) => {
  res.status(404).json({ error: `Not found: ${req.method} ${req.originalUrl}` });
});

// Error handling middleware. Client errors (such as a malformed JSON body) keep
// their 4xx status; anything else is a 500 whose details stay in the server log.
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  const status = Number(err?.status || err?.statusCode);
  if (status >= 400 && status < 500) {
    const error = err.type === 'entity.parse.failed'
      ? 'Invalid request body: not valid JSON'
      : (err.expose && err.message) || 'Bad request';
    return res.status(status).json({ error });
  }
  console.error('Error:', err);
  res.status(500).json({ error: 'Internal server error. Please try again later.' });
});

// Check configuration, connect to MongoDB and start server
export const startServer = async () => {
  const configProblems = findConfigProblems();
  if (configProblems.length > 0) {
    console.error('Cannot start server: configuration problem(s):');
    configProblems.forEach((problem) => console.error(`  - ${problem}`));
    process.exit(1);
  }

  try {
    const mongoUri = process.env.MONGODB_URI || 'mongodb://localhost:27017/lagoon440';

    await mongoose.connect(mongoUri);
    console.log('Connected to MongoDB');

    app.listen(PORT, () => {
      console.log(`Server running on port ${PORT}`);
    });
  } catch (error) {
    console.error('Failed to start server:', error);
    process.exit(1);
  }
};

// For testing purposes
export default app;
