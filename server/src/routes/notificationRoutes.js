import { Router } from 'express';
import mongoose from 'mongoose';
import Notification from '../models/Notification.js';
import User from '../models/User.js';

const router = Router();

router.use(async (request, response, next) => {
  if (!request.session.userId) {
    return response.status(401).json({ error: 'Authentication required.' });
  }

  const user = await User.findOne({
    _id: request.session.userId,
    isActive: true,
  }).select('_id');

  if (!user) {
    request.session.destroy(() => {});
    return response.status(401).json({ error: 'Authentication required.' });
  }

  request.authenticatedUserId = user._id;
  return next();
});

router.get('/', async (request, response) => {
  const requestedLimit = Number.parseInt(request.query.limit, 10);
  const limit = Number.isInteger(requestedLimit)
    ? Math.min(Math.max(requestedLimit, 1), 5)
    : null;
  const notificationQuery = Notification.find({ userId: request.authenticatedUserId })
    .sort({ createdAt: -1 });

  if (limit) notificationQuery.limit(limit);

  const [notifications, unreadCount] = await Promise.all([
    notificationQuery.lean(),
    Notification.countDocuments({ userId: request.authenticatedUserId, isRead: false }),
  ]);

  return response.json({ notifications, unreadCount });
});

router.patch('/:notificationId/read-state', async (request, response) => {
  const { isRead } = request.body ?? {};
  if (typeof isRead !== 'boolean') {
    return response.status(400).json({ error: 'isRead must be a boolean.' });
  }
  if (!mongoose.isValidObjectId(request.params.notificationId)) {
    return response.status(404).json({ error: 'Notification not found.' });
  }

  const notification = await Notification.findOneAndUpdate(
    {
      _id: request.params.notificationId,
      userId: request.authenticatedUserId,
    },
    {
      $set: {
        isRead,
        readAt: isRead ? new Date() : null,
      },
    },
    { new: true, runValidators: true },
  ).lean();

  if (!notification) {
    return response.status(404).json({ error: 'Notification not found.' });
  }

  const unreadCount = await Notification.countDocuments({
    userId: request.authenticatedUserId,
    isRead: false,
  });

  return response.json({ notification, unreadCount });
});

export default router;