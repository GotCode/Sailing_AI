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
import monitorRoutes from './routes/monitor';
import { MonitorAgent, setRunningAgent } from './services/weather/monitorAgent';
import { createForecastProviderFromEnv } from './services/weather/windyClient';
import { getNotifier } from './services/notifier';

const app = express();
const PORT = process.env.PORT || 3000;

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
app.use('/api/monitor', monitorRoutes);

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

// Error handling middleware
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  console.error('Error:', err);
  res.status(500).json({ error: 'Internal server error' });
});

// Connect to MongoDB and start server
export const startServer = async () => {
  try {
    const mongoUri = process.env.MONGODB_URI || 'mongodb://localhost:27017/lagoon440';

    await mongoose.connect(mongoUri);
    console.log('Connected to MongoDB');

    const server = app.listen(PORT, () => {
      console.log(`Server running on port ${PORT}`);
    });

    // Background weather monitoring agent (set MONITOR_AGENT_ENABLED=false to run the API without it).
    let agent: MonitorAgent | null = null;
    if (process.env.MONITOR_AGENT_ENABLED !== 'false') {
      agent = new MonitorAgent({ forecast: createForecastProviderFromEnv(), notifier: getNotifier() });
      setRunningAgent(agent);
      agent.start();
    }

    const shutdown = (signal: string) => {
      console.log(`${signal} received, shutting down`);
      agent?.stop();
      server.close(() => {
        mongoose.disconnect().finally(() => process.exit(0));
      });
      // Leases on any monitor mid-check expire on their own, so another instance picks it up.
      setTimeout(() => process.exit(0), 10000).unref();
    };
    process.once('SIGTERM', () => shutdown('SIGTERM'));
    process.once('SIGINT', () => shutdown('SIGINT'));
  } catch (error) {
    console.error('Failed to start server:', error);
    process.exit(1);
  }
};

// For testing purposes
export default app;
