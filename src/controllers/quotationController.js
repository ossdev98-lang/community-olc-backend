const db = require('../models');
const { success, error } = require('../utils/responseHandler');
const { getIO } = require('../sockets');
const { notifyNewQuotation } = require('../sockets/chatSocket');
const { dispatchPushNotification } = require('../services/pushNotificationService');

async function sendQuotation(req, res) {
  try {
    const { conversationId } = req.params;
    const {
      productName, modelNumber, condition, warranty, message,
    } = req.body;
    const availableQuantity = req.body.availableQuantity ?? req.body.quantityAvailable;
    const price = req.body.price ?? req.body.pricePerUnit;
    const user = req.user;

    if (!String(productName || '').trim() || !Number.isInteger(Number(availableQuantity)) || Number(availableQuantity) < 1 || !Number.isFinite(Number(price)) || Number(price) <= 0) {
      return error(res, 'Product name, available quantity, and a valid price are required', 400);
    }

    const conversation = await db.Conversation.findByPk(conversationId);
    if (!conversation) return error(res, 'Conversation not found', 404);
    if (conversation.owner_user_id !== user.id && conversation.interested_user_id !== user.id) {
      return error(res, 'Not authorized', 403);
    }

    const quotation = await db.Quotation.create({
      conversation_id: conversationId,
      sender_user_id: user.id,
      product_name: String(productName).trim(),
      model_number: modelNumber || null,
      available_quantity: parseInt(availableQuantity, 10) || 0,
      price: Number(price),
      condition: condition || null,
      warranty: warranty || null,
      message: message || null,
    });

    await conversation.update({ last_message_at: new Date() });

    await db.Message.create({
      conversation_id: conversationId,
      sender_user_id: user.id,
      message_type: 'QUOTATION',
      message_text: null,
      attachment_path: null,
      is_read: false,
    });

    const otherUserId = conversation.owner_user_id === user.id ? conversation.interested_user_id : conversation.owner_user_id;

    const notification = await db.Notification.create({
      user_id: otherUserId,
      type: 'new_quotation',
      title: 'New Quotation',
      message: `${user.name} sent a quotation for "${conversation.requirementTitle || 'your requirement'}"`,
      related_id: conversation.id,
      related_type: 'conversation',
    });
    await dispatchPushNotification(notification);

    const full = await db.Quotation.findByPk(quotation.id, {
      include: [{ model: db.User, as: 'sender', attributes: ['id', 'name', 'email'] }],
    });
    const io = getIO();
    if (io) notifyNewQuotation(io, otherUserId, full, conversation);
    return success(res, 'Quotation sent', { quotation: full }, 201);
  } catch (err) {
    return error(res, err.message || 'Failed to send quotation', 500);
  }
}

async function listQuotations(req, res) {
  try {
    const { conversationId } = req.params;
    const user = req.user;
    const conversation = await db.Conversation.findByPk(conversationId);
    if (!conversation) return error(res, 'Conversation not found', 404);
    if (conversation.owner_user_id !== user.id && conversation.interested_user_id !== user.id) {
      return error(res, 'Not authorized', 403);
    }
    const quotations = await db.Quotation.findAll({
      where: { conversation_id: conversationId },
      order: [['created_at', 'ASC']],
      include: [{ model: db.User, as: 'sender', attributes: ['id', 'name', 'email'] }],
    });
    return success(res, 'Quotations fetched', { quotations });
  } catch (err) {
    return error(res, err.message || 'Failed to fetch quotations', 500);
  }
}

module.exports = { sendQuotation, listQuotations };
