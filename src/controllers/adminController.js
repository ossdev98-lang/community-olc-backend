const db = require('../models');
const { success, error } = require('../utils/responseHandler');
const { dispatchPushNotification } = require('../services/pushNotificationService');
const { Op } = require('sequelize');
const config = require('../config/env');
const { sendMail, shopApprovalEmailHtml, shopApprovalEmailText } = require('../utils/mailer');

async function adminDashboard(req, res) {
  try {
    const now = new Date();
    const totalShops = await db.Shop.count();
    const approvedShops = await db.Shop.count({ where: { approval_status: 'APPROVED' } });
    const pendingShops = await db.Shop.count({ where: { approval_status: 'PENDING' } });
    const rejectedShops = await db.Shop.count({ where: { approval_status: 'REJECTED' } });
    const suspendedShops = await db.Shop.count({ where: { approval_status: 'SUSPENDED' } });
    const verifiedShops = await db.Shop.count({ where: { is_verified: true } });
    const activeRequirements = await db.Requirement.count({ where: { status: 'ACTIVE', expires_at: { [Op.gt]: now } } });
    const expiredRequirements = await db.Requirement.count({
      where: {
        [Op.or]: [
          { status: 'EXPIRED' },
          { status: 'ACTIVE', expires_at: { [Op.lte]: now } },
        ],
      },
    });
    const closedRequirements = await db.Requirement.count({ where: { status: 'CLOSED' } });
    const totalInquiries = await db.Conversation.count();

    const recentShops = await db.Shop.findAll({ order: [['created_at', 'DESC']], limit: 5, include: [{ model: db.User, as: 'user', attributes: ['id', 'name', 'email'] }] });
    const recentReqs = await db.Requirement.findAll({
      where: { status: { [Op.ne]: 'EXPIRED' }, expires_at: { [Op.gt]: now } },
      order: [['created_at', 'DESC']],
      limit: 5,
      include: [{ model: db.Shop, as: 'shop', attributes: ['id', 'shop_name'] }],
    });
    const pendingShopRecords = await db.Shop.findAll({
      where: { approval_status: 'PENDING' },
      order: [['created_at', 'DESC']],
      limit: 4,
    });

    const firstMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 6, 1));
    const firstDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 6));
    const [shopRegistrationRows, postedRequirementRows, expiredRequirementRows, categoryRows] = await Promise.all([
      db.sequelize.query(
        `SELECT TO_CHAR(DATE_TRUNC('month', created_at AT TIME ZONE 'UTC'), 'YYYY-MM') AS period, COUNT(*)::int AS count
         FROM shops WHERE created_at >= $fromDate GROUP BY 1 ORDER BY 1`,
        { bind: { fromDate: firstMonth }, type: db.Sequelize.QueryTypes.SELECT },
      ),
      db.sequelize.query(
        `SELECT TO_CHAR(DATE_TRUNC('day', created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS period, COUNT(*)::int AS count
         FROM requirements WHERE created_at >= $fromDate GROUP BY 1 ORDER BY 1`,
        { bind: { fromDate: firstDay }, type: db.Sequelize.QueryTypes.SELECT },
      ),
      db.sequelize.query(
        `SELECT TO_CHAR(DATE_TRUNC('day', expires_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS period, COUNT(*)::int AS count
         FROM requirements
         WHERE (status = 'EXPIRED' OR (status = 'ACTIVE' AND expires_at <= $now))
           AND expires_at >= $fromDate AND expires_at < $toDate
         GROUP BY 1 ORDER BY 1`,
        {
          bind: {
            fromDate: firstDay,
            toDate: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)),
            now,
          },
          type: db.Sequelize.QueryTypes.SELECT,
        },
      ),
      db.sequelize.query(
        `SELECT c.label AS name, COUNT(r.id)::int AS count
         FROM categories c
         LEFT JOIN requirements r ON r.category_id = c.id
         GROUP BY c.id, c.label
         HAVING COUNT(r.id) > 0
         ORDER BY count DESC`,
        { type: db.Sequelize.QueryTypes.SELECT },
      ),
    ]);

    const registrationsByMonth = new Map(shopRegistrationRows.map((row) => [row.period, row.count]));
    const postedByDay = new Map(postedRequirementRows.map((row) => [row.period, row.count]));
    const expiredByDay = new Map(expiredRequirementRows.map((row) => [row.period, row.count]));
    const shopRegistrations = Array.from({ length: 7 }, (_, index) => {
      const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 6 + index, 1));
      const period = month.toISOString().slice(0, 7);
      return { period, count: registrationsByMonth.get(period) || 0 };
    });
    const weeklyRequirements = Array.from({ length: 7 }, (_, index) => {
      const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 6 + index));
      const period = day.toISOString().slice(0, 10);
      return {
        period,
        posted: postedByDay.get(period) || 0,
        expired: expiredByDay.get(period) || 0,
      };
    });

    return success(res, 'Admin dashboard data', {
      stats: {
        totalShops, approvedShops, pendingApprovals: pendingShops, rejectedShops,
        suspendedShops, verifiedShops, activeRequirements, expiredRequirements, closedRequirements, totalInquiries,
      },
      recentShops, pendingShops: pendingShopRecords, recentRequirements: recentReqs,
      shopRegistrations, weeklyRequirements,
      categoryDistribution: categoryRows.map((row) => ({ name: row.name, count: row.count })),
    });
  } catch (err) {
    return error(res, err.message || 'Failed to fetch admin dashboard', 500);
  }
}

async function listShopsAdmin(req, res) {
  try {
    const { page = 1, limit = 20, search, status } = req.query;
    const where = {};
    if (search) {
      where[Op.or] = [{ shop_name: { [Op.iLike]: `%${search}%` } }, { owner_name: { [Op.iLike]: `%${search}%` } }];
    }
    if (status) where.approval_status = status;
    const { count, rows } = await db.Shop.findAndCountAll({
      where, order: [['created_at', 'DESC']],
      limit: parseInt(limit, 10), offset: (parseInt(page, 10) - 1) * parseInt(limit, 10),
      include: [{ model: db.User, as: 'user', attributes: ['id', 'name', 'email', 'status'] }],
    });
    return success(res, 'Shops fetched', {
      shops: rows,
      pagination: { total: count, page: parseInt(page, 10), limit: parseInt(limit, 10), totalPages: Math.ceil(count / parseInt(limit, 10)) },
    });
  } catch (err) {
    return error(res, err.message || 'Failed to fetch shops', 500);
  }
}

async function getShopAdmin(req, res) {
  try {
    const shop = await db.Shop.findByPk(req.params.id, { include: [{ model: db.User, as: 'user', attributes: { exclude: ['password'] } }] });
    if (!shop) return error(res, 'Shop not found', 404);
    return success(res, 'Shop fetched', { shop });
  } catch (err) {
    return error(res, err.message || 'Failed to fetch shop', 500);
  }
}

async function approveShop(req, res) {
  try {
    const { id } = req.params;
    const shop = await db.Shop.findByPk(id);
    if (!shop) return error(res, 'Shop not found', 404);
    await shop.update({ approval_status: 'APPROVED', is_verified: true });
    const user = await db.User.findByPk(shop.user_id);
    await user.update({ status: 'APPROVED', is_verified: true });
    await db.AdminLog.create({ admin_user_id: req.user.id, action: 'APPROVE_SHOP', entity_type: 'shop', entity_id: shop.id });
    const notification = await db.Notification.create({
      user_id: user.id, type: 'shop_approved', title: 'Shop Approved',
      message: `Your shop "${shop.shop_name}" has been approved by admin`,
      related_id: shop.id, related_type: 'shop',
    });
    await dispatchPushNotification(notification);

    try {
      const loginUrl = `${config.frontendUrl}/login`;
      await sendMail({
        to: user.email,
        subject: `Congratulations! Your shop "${shop.shop_name}" is approved`,
        html: shopApprovalEmailHtml({ shopName: shop.shop_name, ownerName: user.name, loginUrl }),
        text: shopApprovalEmailText({ shopName: shop.shop_name, ownerName: user.name, loginUrl }),
      });
    } catch (mailErr) {
      console.error('Failed to send shop approval email:', mailErr.message);
    }

    return success(res, 'Shop approved', { shop });
  } catch (err) {
    return error(res, err.message || 'Failed to approve shop', 500);
  }
}

async function rejectShop(req, res) {
  try {
    const { id } = req.params;
    const { reason } = req.body;
    const shop = await db.Shop.findByPk(id);
    if (!shop) return error(res, 'Shop not found', 404);
    await shop.update({ approval_status: 'REJECTED' });
    const user = await db.User.findByPk(shop.user_id);
    await user.update({ status: 'REJECTED' });
    await db.AdminLog.create({ admin_user_id: req.user.id, action: 'REJECT_SHOP', entity_type: 'shop', entity_id: shop.id, details: reason });
    const notification = await db.Notification.create({
      user_id: user.id, type: 'shop_rejected', title: 'Shop Rejected',
      message: reason ? `Your shop "${shop.shop_name}" was rejected. Reason: ${reason}` : `Your shop "${shop.shop_name}" was rejected.`,
      related_id: shop.id, related_type: 'shop',
    });
    await dispatchPushNotification(notification);
    return success(res, 'Shop rejected', { shop });
  } catch (err) {
    return error(res, err.message || 'Failed to reject shop', 500);
  }
}

async function suspendShop(req, res) {
  try {
    const { id } = req.params;
    const shop = await db.Shop.findByPk(id);
    if (!shop) return error(res, 'Shop not found', 404);
    await shop.update({ approval_status: 'SUSPENDED' });
    const user = await db.User.findByPk(shop.user_id);
    await user.update({ status: 'SUSPENDED' });
    await db.AdminLog.create({ admin_user_id: req.user.id, action: 'SUSPEND_SHOP', entity_type: 'shop', entity_id: shop.id });
    return success(res, 'Shop suspended', { shop });
  } catch (err) {
    return error(res, err.message || 'Failed to suspend shop', 500);
  }
}

async function reactivateShop(req, res) {
  try {
    const { id } = req.params;
    const shop = await db.Shop.findByPk(id);
    if (!shop) return error(res, 'Shop not found', 404);
    await shop.update({ approval_status: 'APPROVED' });
    const user = await db.User.findByPk(shop.user_id);
    await user.update({ status: 'APPROVED' });
    await db.AdminLog.create({ admin_user_id: req.user.id, action: 'REACTIVATE_SHOP', entity_type: 'shop', entity_id: shop.id });
    return success(res, 'Shop reactivated', { shop });
  } catch (err) {
    return error(res, err.message || 'Failed to reactivate shop', 500);
  }
}

async function verifyShop(req, res) {
  try {
    const { id } = req.params;
    const shop = await db.Shop.findByPk(id);
    if (!shop) return error(res, 'Shop not found', 404);
    await shop.update({ is_verified: true });
    await db.AdminLog.create({ admin_user_id: req.user.id, action: 'VERIFY_SHOP', entity_type: 'shop', entity_id: shop.id });
    return success(res, 'Shop verified', { shop });
  } catch (err) {
    return error(res, err.message || 'Failed to verify shop', 500);
  }
}

async function listRequirementsAdmin(req, res) {
  try {
    const { page = 1, limit = 20, search, status } = req.query;
    const where = {
      [Op.and]: [
        { status: { [Op.ne]: 'EXPIRED' } },
        { expires_at: { [Op.gt]: new Date() } },
      ],
    };
    if (search) {
      where[Op.or] = [{ title: { [Op.iLike]: `%${search}%` } }, { product_name: { [Op.iLike]: `%${search}%` } }];
    }
    if (status) where.status = status;
    const { count, rows } = await db.Requirement.findAndCountAll({
      where, order: [['created_at', 'DESC']],
      limit: parseInt(limit, 10), offset: (parseInt(page, 10) - 1) * parseInt(limit, 10),
      include: [{ model: db.Shop, as: 'shop', attributes: ['id', 'shop_name'] }],
    });
    return success(res, 'Requirements fetched', {
      requirements: rows,
      pagination: { total: count, page: parseInt(page, 10), limit: parseInt(limit, 10), totalPages: Math.ceil(count / parseInt(limit, 10)) },
    });
  } catch (err) {
    return error(res, err.message || 'Failed to fetch requirements', 500);
  }
}

async function hideRequirement(req, res) {
  try {
    const { id } = req.params;
    const requirement = await db.Requirement.findByPk(id);
    if (!requirement) return error(res, 'Requirement not found', 404);
    await requirement.update({ status: 'HIDDEN' });
    await db.AdminLog.create({ admin_user_id: req.user.id, action: 'HIDE_REQUIREMENT', entity_type: 'requirement', entity_id: requirement.id });
    return success(res, 'Requirement hidden', { requirement });
  } catch (err) {
    return error(res, err.message || 'Failed to hide requirement', 500);
  }
}

async function unhideRequirement(req, res) {
  try {
    const { id } = req.params;
    const requirement = await db.Requirement.findByPk(id);
    if (!requirement) return error(res, 'Requirement not found', 404);
    await requirement.update({ status: 'ACTIVE' });
    await db.AdminLog.create({ admin_user_id: req.user.id, action: 'UNHIDE_REQUIREMENT', entity_type: 'requirement', entity_id: requirement.id });
    return success(res, 'Requirement restored', { requirement });
  } catch (err) {
    return error(res, err.message || 'Failed to restore requirement', 500);
  }
}

async function listReports(req, res) {
  try {
    const { page = 1, limit = 20, status } = req.query;
    const where = {};
    if (status) where.status = status;
    const { count, rows } = await db.Report.findAndCountAll({
      where, order: [['created_at', 'DESC']],
      limit: parseInt(limit, 10), offset: (parseInt(page, 10) - 1) * parseInt(limit, 10),
      include: [
        { model: db.User, as: 'reporter', attributes: ['id', 'name'] },
        { model: db.User, as: 'reportedUser', attributes: ['id', 'name'] },
        { model: db.Requirement, as: 'requirement', attributes: ['id', 'title'] },
      ],
    });
    return success(res, 'Reports fetched', {
      reports: rows,
      pagination: { total: count, page: parseInt(page, 10), limit: parseInt(limit, 10), totalPages: Math.ceil(count / parseInt(limit, 10)) },
    });
  } catch (err) {
    return error(res, err.message || 'Failed to fetch reports', 500);
  }
}

async function updateReport(req, res) {
  try {
    const { id } = req.params;
    const { status, adminNotes } = req.body;
    const report = await db.Report.findByPk(id);
    if (!report) return error(res, 'Report not found', 404);
    await report.update({ status, admin_notes: adminNotes });
    await db.AdminLog.create({ admin_user_id: req.user.id, action: 'UPDATE_REPORT', entity_type: 'report', entity_id: report.id });
    return success(res, 'Report updated', { report });
  } catch (err) {
    return error(res, err.message || 'Failed to update report', 500);
  }
}

async function listAdminLogs(req, res) {
  try {
    const { page = 1, limit = 50 } = req.query;
    const { count, rows } = await db.AdminLog.findAndCountAll({
      order: [['created_at', 'DESC']],
      limit: parseInt(limit, 10), offset: (parseInt(page, 10) - 1) * parseInt(limit, 10),
      include: [{ model: db.User, as: 'adminUser', attributes: ['id', 'name', 'email'] }],
    });
    return success(res, 'Admin logs fetched', { logs: rows, pagination: { total: count, page: parseInt(page, 10), limit: parseInt(limit, 10), totalPages: Math.ceil(count / parseInt(limit, 10)) } });
  } catch (err) {
    return error(res, err.message || 'Failed to fetch admin logs', 500);
  }
}

module.exports = {
  adminDashboard, listShopsAdmin, getShopAdmin, approveShop, rejectShop,
  suspendShop, reactivateShop, verifyShop, listRequirementsAdmin,
  hideRequirement, unhideRequirement, listReports, updateReport, listAdminLogs,
};
