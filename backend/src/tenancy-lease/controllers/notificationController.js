const notificationRepo = require('../repositories/notificationRepo');
const { isUuid } = require('../../shared/ids');
const { presentNotification } = require('../presenters');

// GET /api/notifications?unread=true
exports.list = async (req, res) => {
  const { items, unreadCount } = await notificationRepo.listForUser(req.user.id, req.query.unread === 'true');
  res.json({ unreadCount, items: items.map(presentNotification) });
};

// PATCH /api/notifications/:id/read
exports.markRead = async (req, res) => {
  if (!isUuid(req.params.id)) return res.status(404).json({ message: 'Notification not found' });
  const n = await notificationRepo.markRead(req.params.id, req.user.id);
  if (!n) return res.status(404).json({ message: 'Notification not found' });
  res.json(presentNotification(n));
};

// PATCH /api/notifications/read-all
exports.markAllRead = async (req, res) => {
  res.json({ updated: await notificationRepo.markAllRead(req.user.id) });
};
