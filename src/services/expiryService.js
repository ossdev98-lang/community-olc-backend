const db = require('../models');
const { Op } = require('sequelize');
const { removeUploadedFiles } = require('../utils/uploadFiles');

const BATCH_SIZE = 100;

function isExpired(requirement) {
  const expiresAt = requirement?.expires_at ?? requirement?.expiresAt;
  return requirement?.status !== 'ACTIVE'
    || !expiresAt
    || new Date(expiresAt).getTime() <= Date.now();
}

async function runExpiryCheck() {
  const now = new Date();
  let removed = 0;

  while (true) {
    const transaction = await db.sequelize.transaction();
    let requirementIds;
    let requirementImagePaths;
    let messageAttachmentPaths;

    try {
      const expiredRequirements = await db.Requirement.findAll({
        attributes: ['id'],
        where: {
          [Op.or]: [
            { status: 'EXPIRED' },
            { expires_at: { [Op.lte]: now } },
          ],
        },
        order: [['id', 'ASC']],
        limit: BATCH_SIZE,
        transaction,
        lock: transaction.LOCK.UPDATE,
        skipLocked: true,
        raw: true,
      });

      requirementIds = expiredRequirements.map((requirement) => requirement.id);
      if (requirementIds.length === 0) {
        await transaction.commit();
        break;
      }

      const [images, conversations] = await Promise.all([
        db.RequirementImage.findAll({
          attributes: ['image_path'],
          where: { requirement_id: { [Op.in]: requirementIds } },
          transaction,
          raw: true,
        }),
        db.Conversation.findAll({
          attributes: ['id'],
          where: { requirement_id: { [Op.in]: requirementIds } },
          transaction,
          raw: true,
        }),
      ]);
      requirementImagePaths = images.map((image) => image.image_path);

      const conversationIds = conversations.map((conversation) => conversation.id);
      messageAttachmentPaths = conversationIds.length
        ? (await db.Message.findAll({
          attributes: ['attachment_path'],
          where: {
            conversation_id: { [Op.in]: conversationIds },
            attachment_path: { [Op.ne]: null },
          },
          transaction,
          raw: true,
        })).map((message) => message.attachment_path)
        : [];

      await Promise.all([
        removeUploadedFiles('requirements', requirementImagePaths),
        removeUploadedFiles('chat', messageAttachmentPaths),
      ]);
      await db.Requirement.destroy({
        where: { id: { [Op.in]: requirementIds } },
        transaction,
      });
      await transaction.commit();
    } catch (err) {
      if (!transaction.finished) await transaction.rollback();
      throw err;
    }

    removed += requirementIds.length;
  }

  return removed;
}

module.exports = { isExpired, runExpiryCheck };
