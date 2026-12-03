import express from 'express';
import { authMiddleware, AuthRequest } from '../middleware/auth';
import User from '../models/User';
import { getNotifier } from '../services/notifier';

// Weather alerts are no longer sent through here: the weather monitoring agent
// (services/weather/monitorAgent.ts) decides and sends them itself.

const router = express.Router();

// Send a push notification to the signed-in user's devices
router.post('/push', authMiddleware, async (req: AuthRequest, res) => {
  try {
    const { title, body, data } = req.body ?? {};
    if (typeof title !== 'string' || typeof body !== 'string' || !title || !body) {
      return res.status(400).json({ error: 'title and body are required' });
    }

    const user = await User.findById(req.userId);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    const result = await getNotifier().push(user, {
      title: title.slice(0, 200),
      body: body.slice(0, 1000),
      data: data && typeof data === 'object' ? data : undefined,
      priority: 'default',
    });
    if (!result.sent) {
      return res.status(400).json({ error: result.reason });
    }
    res.json({ success: true });
  } catch (error) {
    console.error('Send push notification error:', error);
    res.status(500).json({ error: 'Failed to send push notification' });
  }
});

// Send an SMS to the signed-in user's phone number
router.post('/sms', authMiddleware, async (req: AuthRequest, res) => {
  try {
    const { message } = req.body ?? {};
    if (typeof message !== 'string' || !message) {
      return res.status(400).json({ error: 'message is required' });
    }

    const notifier = getNotifier();
    if (!notifier.smsConfigured) {
      return res.status(503).json({ error: 'SMS service not configured' });
    }

    const user = await User.findById(req.userId);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    const result = await notifier.sms(user, message);
    if (!result.sent) {
      return res.status(400).json({ error: result.reason });
    }
    res.json({ success: true });
  } catch (error) {
    console.error('Send SMS error:', error);
    res.status(500).json({ error: 'Failed to send SMS' });
  }
});

export default router;
