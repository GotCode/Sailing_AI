import express from 'express';
import { body, validationResult } from 'express-validator';
import { authMiddleware, AuthRequest } from '../middleware/auth';
import Route from '../models/Route';
import { handleRouteError } from '../utils/errors';

const router = express.Router();

// Get all routes for user (with pagination)
router.get('/', authMiddleware, async (req: AuthRequest, res) => {
  try {
    // Pagination parameters
    const page = parseInt(req.query.page as string) || 1;
    const limit = parseInt(req.query.limit as string) || 20;
    const skip = (page - 1) * limit;

    // Ensure reasonable limits
    const validLimit = Math.min(Math.max(limit, 1), 100);

    const routes = await Route.find({ userId: req.userId })
      .sort({ updatedAt: -1 })
      .skip(skip)
      .limit(validLimit);

    const total = await Route.countDocuments({ userId: req.userId });

    res.json({
      routes,
      pagination: {
        page,
        limit: validLimit,
        total,
        pages: Math.ceil(total / validLimit),
      },
    });
  } catch (error) {
    handleRouteError(res, error, 'Failed to fetch routes');
  }
});

// Get single route
router.get('/:id', authMiddleware, async (req: AuthRequest, res) => {
  try {
    const route = await Route.findOne({ _id: req.params.id, userId: req.userId });
    if (!route) {
      return res.status(404).json({ error: 'Route not found' });
    }

    res.json({ route });
  } catch (error) {
    handleRouteError(res, error, 'Failed to fetch route');
  }
});

const waypointCoordinateValidators = [
  body('waypoints.*.latitude').optional().isFloat({ min: -90, max: 90 }),
  body('waypoints.*.longitude').optional().isFloat({ min: -180, max: 180 }),
];

// Passage plan (timing, weather sources, Plan B ports) and pre-departure checklist
const passagePlanValidators = [
  body('passagePlan').optional({ values: 'null' }).isObject(),
  body('passagePlan.bufferPct').optional().isFloat({ min: 0, max: 100 }),
  body('passagePlan.planBPorts').optional().isArray({ max: 10 }).withMessage('At most 10 Plan B ports'),
  body('passagePlan.planBPorts.*.name').optional().isString().trim().isLength({ min: 1, max: 80 }),
  body('passagePlan.planBPorts.*.latitude').optional().isFloat({ min: -90, max: 90 }),
  body('passagePlan.planBPorts.*.longitude').optional().isFloat({ min: -180, max: 180 }),
  body('passagePlan.notes').optional().isArray({ max: 20 }),
  body('passagePlan.distanceNm').optional().isFloat({ min: 0 }),
  body('passagePlan.averageSpeedKts').optional().isFloat({ min: 0, max: 50 }),
  body('passagePlan.forecastLabel').optional().isString().isLength({ max: 80 }),
  body('checklist').optional({ values: 'null' }).isArray({ max: 50 }),
  body('checklist.*.id').optional().isString().isLength({ min: 1, max: 50 }),
  body('checklist.*.done').optional().isBoolean(),
];

const createRouteValidators = [
  body('name').isString().trim().isLength({ min: 1, max: 200 }),
  body('clientId').optional().isString().isLength({ min: 1, max: 100 }),
  body('startDate').optional({ values: 'null' }).isISO8601(),
  body('waypoints').isArray({ min: 2 }).withMessage('A route needs at least 2 waypoints'),
  ...waypointCoordinateValidators,
  ...passagePlanValidators,
];

const updateRouteValidators = [
  body('name').optional().isString().trim().isLength({ min: 1, max: 200 }),
  body('startDate').optional({ values: 'null' }).isISO8601(),
  body('waypoints').optional().isArray({ min: 2 }).withMessage('A route needs at least 2 waypoints'),
  ...waypointCoordinateValidators,
  ...passagePlanValidators,
];

// Create route
router.post('/', authMiddleware, createRouteValidators, async (req: AuthRequest, res: express.Response) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ errors: errors.array() });
  }
  try {
    const { name, waypoints, clientId, startDate, passagePlan, checklist } = req.body;

    // Idempotent upload: retrying a create (e.g. after a dropped connection at sea) with the
    // same clientId updates the existing route instead of creating a duplicate.
    if (clientId) {
      const existing = await Route.findOne({ userId: req.userId, clientId });
      if (existing) {
        existing.name = name;
        existing.waypoints = waypoints;
        if (startDate !== undefined) existing.startDate = startDate || undefined;
        if (passagePlan !== undefined) existing.passagePlan = passagePlan || undefined;
        if (checklist !== undefined) existing.checklist = checklist || [];
        await existing.save();
        return res.status(200).json({ route: existing });
      }
    }

    const route = new Route({
      userId: req.userId,
      clientId,
      name,
      waypoints,
      startDate: startDate || undefined,
      passagePlan: passagePlan || undefined,
      checklist: checklist || [],
    });

    await route.save();
    res.status(201).json({ route });
  } catch (error) {
    handleRouteError(res, error, 'Failed to create route');
  }
});

// Update route
router.put('/:id', authMiddleware, updateRouteValidators, async (req: AuthRequest, res: express.Response) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ errors: errors.array() });
  }
  try {
    const { name, waypoints, active, completed, startDate, passagePlan, checklist } = req.body;

    const route = await Route.findOne({ _id: req.params.id, userId: req.userId });
    if (!route) {
      return res.status(404).json({ error: 'Route not found' });
    }

    if (name !== undefined) route.name = name;
    if (waypoints !== undefined) route.waypoints = waypoints;
    if (active !== undefined) route.active = active;
    if (completed !== undefined) route.completed = completed;
    if (startDate !== undefined) route.startDate = startDate || undefined;
    if (passagePlan !== undefined) route.passagePlan = passagePlan || undefined;
    if (checklist !== undefined) route.checklist = checklist || [];

    await route.save();
    res.json({ route });
  } catch (error) {
    handleRouteError(res, error, 'Failed to update route');
  }
});

// Delete route
router.delete('/:id', authMiddleware, async (req: AuthRequest, res) => {
  try {
    const route = await Route.findOneAndDelete({ _id: req.params.id, userId: req.userId });
    if (!route) {
      return res.status(404).json({ error: 'Route not found' });
    }

    res.json({ success: true });
  } catch (error) {
    handleRouteError(res, error, 'Failed to delete route');
  }
});

// Activate route (set as active, deactivate others)
router.post('/:id/activate', authMiddleware, async (req: AuthRequest, res) => {
  try {
    // Look up the target first so an invalid id doesn't deactivate the user's current route
    const route = await Route.findOne({ _id: req.params.id, userId: req.userId });
    if (!route) {
      return res.status(404).json({ error: 'Route not found' });
    }

    // Deactivate all other routes, then activate the selected one
    await Route.updateMany({ userId: req.userId, _id: { $ne: route._id } }, { active: false });
    route.active = true;
    await route.save();

    res.json({ route });
  } catch (error) {
    handleRouteError(res, error, 'Failed to activate route');
  }
});

export default router;
