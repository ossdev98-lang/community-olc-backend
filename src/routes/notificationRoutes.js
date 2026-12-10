const express = require('express');
const router = express.Router();
const { authMiddleware } = require('../middleware/authMiddleware');
const notificationController = require('../controllers/notificationController');
const { validationMiddleware } = require('../middleware/validationMiddleware');
const { z } = require('zod');

const pushSubscriptionSchema = z.object({ token: z.string().min(20).max(4096) });

router.post('/push-subscriptions', authMiddleware, validationMiddleware(pushSubscriptionSchema), notificationController.registerPushSubscription);
router.delete('/push-subscriptions', authMiddleware, validationMiddleware(pushSubscriptionSchema), notificationController.removePushSubscription);
router.get('/', authMiddleware, notificationController.listNotifications);
router.patch('/:id/read', authMiddleware, notificationController.markRead);
router.patch('/read-all', authMiddleware, notificationController.markAllRead);
router.get('/unread-count', authMiddleware, notificationController.unreadCount);

module.exports = router;
