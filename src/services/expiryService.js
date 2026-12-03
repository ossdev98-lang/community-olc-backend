const fs = require('fs');
const path = require('path');
const db = require('../models');
const config = require('../config/env');
const { Op } = require('sequelize');

const BATCH_SIZE = 100;

async function removeUploadedFiles(folder, storedPaths) {
  const fileNames = [...new Set(storedPaths
    .filter(Boolean)
    .map((storedPath) => path.basename(String(storedPath).replace(/\\/g, '/')))
    .filter((fileName) => fileName && fileName !== '.' && fileName !== '..'))];
  let firstFailure;

  await Promise.all(fileNames.map(async (fileName) => {
    const filePath = path.resolve(config.upload.dir, folder, fileName);
    try {
      await fs.promises.unlink(filePath);
    } catch (err) {
      if (err.code !== 'ENOENT') {
        console.error(`Failed to remove expired ${folder} file ${fileName}:`, err.message);
        if (!firstFailure) firstFailure = err;
      }
    }
  }));
  if (firstFailure) throw firstFailure;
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

module.exports = { runExpiryCheck };
