const { applicationDefault, cert, getApps, initializeApp } = require('firebase-admin/app');
const { getMessaging } = require('firebase-admin/messaging');
const { Op } = require('sequelize');
const db = require('../models');
const config = require('../config/env');

let firebaseApp;
let configurationWarningShown = false;

function isPushConfigured() {
  return Boolean(process.env.FIREBASE_SERVICE_ACCOUNT_JSON || process.env.GOOGLE_APPLICATION_CREDENTIALS);
}

function getMessagingClient() {
  if (firebaseApp) return getMessaging(firebaseApp);

  let credential;
  if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    credential = cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON));
  } else if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
    credential = applicationDefault();
  } else {
    if (!configurationWarningShown) {
      console.warn('Firebase push disabled: configure FIREBASE_SERVICE_ACCOUNT_JSON or GOOGLE_APPLICATION_CREDENTIALS');
      configurationWarningShown = true;
    }
    return null;
  }

  firebaseApp = getApps().find((app) => app.name === 'olc-push')
    || initializeApp({ credential }, 'olc-push');
  return getMessaging(firebaseApp);
}

function getNotificationUrl(notification) {
  if (notification.related_type === 'conversation' && notification.related_id) {
    return `/inquiries/${notification.related_id}`;
  }
  if (notification.related_type === 'requirement' && notification.related_id) {
    return `/requirements/${notification.related_id}`;
  }
  if (notification.related_type === 'shop' && notification.related_id) {
    return `/shops/${notification.related_id}`;
  }
  return '/notifications';
}

async function sendPushNotification(notification) {
  const messaging = getMessagingClient();
  if (!messaging) return;

  const subscriptions = await db.PushSubscription.findAll({
    where: { user_id: notification.user_id },
    attributes: ['token'],
  });
  const tokens = subscriptions.map((subscription) => subscription.token);
  if (!tokens.length) return;

  const data = {
    title: notification.title,
    body: String(notification.message || '').slice(0, 500),
    url: getNotificationUrl(notification),
    type: notification.type,
    notificationId: String(notification.id),
  };

  for (let offset = 0; offset < tokens.length; offset += 500) {
    const batch = tokens.slice(offset, offset + 500);
    const response = await messaging.sendEachForMulticast({
      tokens: batch,
      data,
      webpush: { headers: { Urgency: 'high' } },
    });
    const invalidTokens = response.responses
      .map((result, index) => ({ result, token: batch[index] }))
      .filter(({ result }) => !result.success && [
        'messaging/invalid-registration-token',
        'messaging/registration-token-not-registered',
      ].includes(result.error?.code))
      .map(({ token }) => token);

    if (invalidTokens.length) {
      await db.PushSubscription.destroy({ where: { token: { [Op.in]: invalidTokens } } });
    }
    const remainingFailures = response.responses
      .filter((result) => !result.success && ![
        'messaging/invalid-registration-token',
        'messaging/registration-token-not-registered',
      ].includes(result.error?.code))
      .map((result) => result.error?.code || 'unknown error');
    if (remainingFailures.length) {
      console.error(`Firebase push partially failed for notification ${notification.id}: ${remainingFailures.join(', ')}`);
    }
  }
}

async function dispatchPushNotification(notification) {
  try {
    await sendPushNotification(notification);
  } catch (err) {
    console.error(`Failed to dispatch push notification ${notification.id}:`, err);
  }
}

module.exports = { dispatchPushNotification, isPushConfigured };
