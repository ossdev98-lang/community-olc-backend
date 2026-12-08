const nodemailer = require('nodemailer');
const config = require('../config/env');

let transporter = null;

function getTransporter() {
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: config.smtp.host,
      port: config.smtp.port,
      secure: config.smtp.secure,
      auth: config.smtp.user && config.smtp.pass
        ? { user: config.smtp.user, pass: config.smtp.pass }
        : undefined,
    });
  }
  return transporter;
}

async function sendMail({ to, subject, html, text }) {
  const transport = getTransporter();
  // In development without SMTP credentials, log instead of sending so the app
  // never crashes when email is not configured.
  if (!config.smtp.user || !config.smtp.pass) {
    console.log('[MAILER] SMTP not configured. Email skipped:', { to, subject });
    return { messageId: 'dev-dry-run', skipped: true };
  }
  return transport.sendMail({
    from: config.smtp.from,
    to,
    subject,
    text,
    html,
  });
}

function shopApprovalEmailHtml({ shopName, ownerName, loginUrl }) {
  return `
    <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1a202c;">
      <h2 style="color: #176FA9;">Congratulations, ${ownerName || 'Shop Owner'}!</h2>
      <p>Your shop <strong>${shopName}</strong> has been <strong>approved</strong> by the OLC Community admin.</p>
      <p>Your shop is now live and verified. You can start posting requirements and receiving inquiries from the community.</p>
      <p style="margin: 24px 0;">
        <a href="${loginUrl}" style="background:#176FA9;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none;">Open your shop dashboard</a>
      </p>
      <p>Thank you for being part of the OLC Community.</p>
    </div>
  `;
}

function shopApprovalEmailText({ shopName, ownerName }) {
  return `Congratulations, ${ownerName || 'Shop Owner'}!\n\nYour shop "${shopName}" has been approved by the OLC Community admin. Your shop is now live and verified. You can start posting requirements and receiving inquiries from the community.\n\nThank you for being part of the OLC Community.`;
}

function passwordResetEmailHtml({ otp }) {
  return `
    <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1a202c;">
      <h2 style="color: #176FA9;">Password reset request</h2>
      <p>Use this one-time code to reset your OLC Community password:</p>
      <p style="font-size: 28px; font-weight: bold; letter-spacing: 6px;">${otp}</p>
      <p>This code expires in 15 minutes. If you did not request a password reset, you can ignore this email.</p>
    </div>
  `;
}

function passwordResetEmailText({ otp }) {
  return `Use this one-time code to reset your OLC Community password: ${otp}\n\nThis code expires in 15 minutes. If you did not request a password reset, you can ignore this email.`;
}

module.exports = {
  sendMail,
  shopApprovalEmailHtml,
  shopApprovalEmailText,
  passwordResetEmailHtml,
  passwordResetEmailText,
  getTransporter,
};
