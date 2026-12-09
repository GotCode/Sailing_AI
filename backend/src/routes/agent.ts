/**
 * /api/agent: the app registers its active passage with the server's passage agent (v3.1 #8,
 * #9) and reads what the agent found (storm and hurricane warnings, new NOAA forecast).
 *
 *   PUT    /api/agent/passage           register / update the watched passage and its settings
 *   GET    /api/agent/status            warnings, check times, forecast update
 *   POST   /api/agent/grib-update/ack   the user has seen the forecast update
 *   DELETE /api/agent/passage           stop watching (the record is kept, marked inactive)
 */
import express from 'express';
import { body, validationResult } from 'express-validator';
import rateLimit from 'express-rate-limit';
import { authMiddleware, AuthRequest } from '../middleware/auth';
import AgentPassage from '../models/AgentPassage';
import { handleRouteError } from '../utils/errors';
import { agentStatus } from '../services/passageAgent';
import { GRIB_VARIABLES } from '../shared/noaaGribFilter';

const router = express.Router();

const agentLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 120,
  keyGenerator: (req) => `user:${(req as AuthRequest).userId}`,
  message: { error: 'Too many requests. Please try again later.' },
  standardHeaders: true,
  legacyHeaders: false,
});

router.use(authMiddleware, agentLimiter);

const VARIABLES = GRIB_VARIABLES.map((v) => v.id);

const passageValidators = [
  body('routeId').isString().trim().isLength({ min: 1, max: 100 }),
  body('name').isString().trim().isLength({ min: 1, max: 120 }),
  body('points').isArray({ min: 2, max: 200 }).withMessage('A passage needs 2-200 points'),
  body('points.*.latitude').isFloat({ min: -90, max: 90 }),
  body('points.*.longitude').isFloat({ min: -180, max: 180 }),
  body('points.*.eta').optional({ values: 'null' }).isISO8601(),
  body('points.*.plannedWindKts').optional({ values: 'null' }).isFloat({ min: 0, max: 200 }),
  body('points.*.name').optional().isString().isLength({ max: 80 }),
  body('departure').optional({ values: 'null' }).isISO8601(),
  body('eta').optional({ values: 'null' }).isISO8601(),
  body('area.south').isFloat({ min: -90, max: 90 }),
  body('area.north').isFloat({ min: -90, max: 90 }),
  body('area.west').isFloat({ min: -180, max: 180 }),
  body('area.east').isFloat({ min: -180, max: 180 }),
  body('gribHours').optional().isInt({ min: 24, max: 384 }),
  body('variables').optional().isArray({ max: VARIABLES.length }),
  body('variables.*').optional().isIn(VARIABLES),
  body('resolution').optional().isIn(['0p25', '0p50', '1p00']),
  body('stormAlerts').optional().isBoolean(),
  body('stormCheckHours').optional().isInt({ min: 1, max: 168 }),
  body('gribRefresh').optional().isBoolean(),
];

router.put('/passage', passageValidators, async (req: AuthRequest, res: express.Response) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    res.status(400).json({ error: errors.array()[0].msg === 'Invalid value' ? `Invalid ${(errors.array()[0] as any).path}` : errors.array()[0].msg });
    return;
  }
  try {
    const b = req.body;
    if (b.area.south >= b.area.north || b.area.west >= b.area.east) {
      res.status(400).json({ error: 'Invalid area: south < north and west < east are needed' });
      return;
    }
    const variables: string[] = Array.isArray(b.variables) && b.variables.length ? b.variables : ['wind', 'gust', 'pressure', 'waves'];
    if (!variables.includes('wind')) variables.unshift('wind');
    const existing = await AgentPassage.findOne({ userId: req.userId });
    const samePassage = existing?.active && existing.routeId === b.routeId;
    const update = {
      userId: req.userId,
      active: true,
      routeId: b.routeId,
      name: b.name,
      points: b.points.map((p: any) => ({
        latitude: Number(p.latitude),
        longitude: Number(p.longitude),
        eta: p.eta ? new Date(p.eta) : undefined,
        plannedWindKts: p.plannedWindKts === undefined || p.plannedWindKts === null ? undefined : Number(p.plannedWindKts),
        name: p.name,
      })),
      departure: b.departure ? new Date(b.departure) : undefined,
      eta: b.eta ? new Date(b.eta) : undefined,
      area: { south: Number(b.area.south), north: Number(b.area.north), west: Number(b.area.west), east: Number(b.area.east) },
      gribHours: b.gribHours ?? 144,
      variables,
      resolution: b.resolution ?? '0p25',
      stormAlerts: b.stormAlerts ?? true,
      stormCheckHours: b.stormCheckHours ?? 12,
      gribRefresh: b.gribRefresh ?? true,
      // A new passage starts fresh and is checked on the next pass
      ...(samePassage
        ? {}
        : { alerts: [], notifiedAlertIds: [], hurricaneMode: false, nextStormCheckAt: null, nextGribAt: null, lastGribCycle: undefined, gribUpdate: null }),
    };
    const agent = await AgentPassage.findOneAndUpdate({ userId: req.userId }, update, { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true });
    // A shorter interval takes effect now
    if (agent && samePassage && agent.lastStormCheckAt) {
      const next = new Date(agent.lastStormCheckAt.getTime() + (agent.hurricaneMode ? 1 : agent.stormCheckHours) * 3600000);
      if (!agent.nextStormCheckAt || next < agent.nextStormCheckAt) {
        agent.nextStormCheckAt = next;
        await agent.save();
      }
    }
    res.json(agentStatus(agent));
  } catch (error) {
    handleRouteError(res, error, 'Failed to register the passage');
  }
});

router.get('/status', async (req: AuthRequest, res) => {
  try {
    res.json(agentStatus(await AgentPassage.findOne({ userId: req.userId })));
  } catch (error) {
    handleRouteError(res, error, 'Failed to read the agent status');
  }
});

router.post('/grib-update/ack', async (req: AuthRequest, res) => {
  try {
    const agent = await AgentPassage.findOne({ userId: req.userId });
    if (agent?.gribUpdate) {
      agent.gribUpdate = { ...(agent.gribUpdate as any).toObject?.() ?? agent.gribUpdate, acknowledged: true };
      await agent.save();
    }
    res.json(agentStatus(agent));
  } catch (error) {
    handleRouteError(res, error, 'Failed to update the agent');
  }
});

router.delete('/passage', async (req: AuthRequest, res) => {
  try {
    const agent = await AgentPassage.findOneAndUpdate({ userId: req.userId }, { active: false }, { new: true });
    res.json(agentStatus(agent));
  } catch (error) {
    handleRouteError(res, error, 'Failed to stop the agent');
  }
});

export default router;
