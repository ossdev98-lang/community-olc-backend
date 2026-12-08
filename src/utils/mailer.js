const nodemailer = require('nodemailer');
const path = require('path');
const config = require('../config/env');

const logoContentId = 'ozone-lapcare-logo';
const logoPath = path.resolve(__dirname, '../logo/ozone_lapcare_icon_transparent.png');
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
    attachments: html && html.includes(`cid:${logoContentId}`)
      ? [{
        filename: 'ozone_lapcare_icon_transparent.png',
        path: logoPath,
        cid: logoContentId,
        contentType: 'image/png',
        contentDisposition: 'inline',
      }]
      : [],
  });
}

function escapeHtml(value) {
  const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return String(value == null ? '' : value).replace(/[&<>"']/g, (character) => entities[character]);
}

function emailShell({ preheader, content }) {
  return `
    <!doctype html>
    <html lang="en">
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <title>Ozone Lapcare Community</title>
      </head>
      <body style="margin:0;padding:0;background-color:#f1f5f9;font-family:Arial,Helvetica,sans-serif;color:#183247;">
        <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(preheader)}</div>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f1f5f9" style="width:100%;background-color:#f1f5f9;">
          <tr>
            <td align="center" style="padding:36px 14px;">
              <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;border-collapse:separate;border-spacing:0;">
                <tr>
                  <td bgcolor="#102b40" style="padding:22px 28px;background-color:#102b40;border-radius:16px 16px 0 0;">
                    <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                      <tr>
                        <td width="70" height="75" valign="middle" style="width:70px;height:75px;">
                          <img src="cid:${logoContentId}" width="70" height="75" alt="Ozone Lapcare" style="display:block;width:70px;height:75px;border:0;border-radius:11px;">
                        </td>
                        <td style="padding-left:16px;color:#ffffff;font-size:11px;font-weight:700;letter-spacing:3px;">COMMUNITY<br><span style="color:#80ddd5;font-size:10px;font-weight:500;letter-spacing:1.5px;">BUSINESS NETWORK</span></td>
                      </tr>
                    </table>
                  </td>
                </tr>
                <tr>
                  <td bgcolor="#ffffff" style="padding:34px 32px 32px;background-color:#ffffff;">
                    ${content}
                  </td>
                </tr>
                <tr>
                  <td align="center" bgcolor="#f8fafc" style="padding:19px 24px;background-color:#f8fafc;border-top:1px solid #e6edf2;border-radius:0 0 16px 16px;color:#718096;font-size:11px;line-height:1.6;">
                    Ozone Lapcare Community<br>
                    A trusted space for hardware businesses
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      </body>
    </html>
  `;
}

function shopApprovalEmailHtml({ shopName, ownerName, loginUrl }) {
  const safeOwnerName = escapeHtml(ownerName || 'Shop Owner');
  const safeShopName = escapeHtml(shopName);
  const safeLoginUrl = escapeHtml(loginUrl);

  return emailShell({
    preheader: `Good news, ${ownerName || 'Shop Owner'} - your shop has been approved.`,
    content: `
      <p style="margin:0 0 12px;color:#168d88;font-size:11px;font-weight:700;letter-spacing:1.8px;text-transform:uppercase;">Shop approval</p>
      <h1 style="margin:0 0 12px;color:#102b40;font-size:28px;line-height:1.25;letter-spacing:-0.5px;">Hi, ${safeOwnerName}</h1>
      <p style="margin:0 0 24px;color:#526779;font-size:15px;line-height:1.7;">Your shop is approved and now part of the Ozone Lapcare Community.</p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f0faf9" style="width:100%;margin:0 0 24px;border:1px solid #d5efec;border-radius:12px;background-color:#f0faf9;">
        <tr>
          <td style="padding:18px 20px;">
            <p style="margin:0 0 6px;color:#168d88;font-size:10px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;">Approved shop</p>
            <p style="margin:0;color:#17384b;font-size:18px;font-weight:700;line-height:1.4;">${safeShopName}</p>
          </td>
          <td align="right" valign="middle" style="padding:18px 20px 18px 0;color:#168d58;font-size:12px;font-weight:700;white-space:nowrap;">&#10003; VERIFIED</td>
        </tr>
      </table>
      <p style="margin:0 0 22px;color:#526779;font-size:14px;line-height:1.7;">Your shop is live. You can now post requirements, connect with other businesses, and receive inquiries from the community.</p>
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto 22px;">
        <tr>
          <td align="center" bgcolor="#176fa9" style="border-radius:8px;background-color:#176fa9;">
            <a href="${safeLoginUrl}" style="display:inline-block;padding:14px 24px;border:1px solid #176fa9;border-radius:8px;color:#ffffff;font-size:14px;font-weight:700;text-decoration:none;">Open your shop dashboard&nbsp;&rarr;</a>
          </td>
        </tr>
      </table>
      <p style="margin:0;color:#718096;font-size:12px;line-height:1.6;">Thanks for being part of OLC Community. We're glad to have your business on board.</p>
    `,
  });
}

function shopApprovalEmailText({ shopName, ownerName, loginUrl }) {
  return `Hi, ${ownerName || 'Shop Owner'}\n\nYour shop "${shopName}" is approved and now part of the Ozone Lapcare Community.\n\nYour shop is live. You can now post requirements, connect with other businesses, and receive inquiries from the community.\n\nOpen your shop dashboard: ${loginUrl}\n\nThanks for being part of OLC Community.`;
}

function passwordResetEmailHtml({ otp }) {
  const safeOtp = escapeHtml(otp);

  return emailShell({
    preheader: 'Your OLC Community password reset code is inside.',
    content: `
      <p style="margin:0 0 12px;color:#176fa9;font-size:11px;font-weight:700;letter-spacing:1.8px;text-transform:uppercase;">Account security</p>
      <h1 style="margin:0 0 12px;color:#102b40;font-size:28px;line-height:1.25;letter-spacing:-0.5px;">Reset your password</h1>
      <p style="margin:0 0 24px;color:#526779;font-size:15px;line-height:1.7;">Use this one-time code to continue. Enter it on the password reset page to choose a new password.</p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f2f8fc" style="width:100%;margin:0 0 22px;border:1px solid #dceaf3;border-radius:12px;background-color:#f2f8fc;">
        <tr>
          <td align="center" style="padding:22px 16px;">
            <p style="margin:0 0 9px;color:#718096;font-size:10px;font-weight:700;letter-spacing:1.6px;text-transform:uppercase;">Your verification code</p>
            <p style="margin:0;color:#102b40;font-family:Arial,Helvetica,sans-serif;font-size:32px;font-weight:800;letter-spacing:9px;line-height:1.3;">${safeOtp}</p>
          </td>
        </tr>
      </table>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#fff8e8" style="width:100%;margin:0 0 22px;border-left:3px solid #e7a83e;background-color:#fff8e8;">
        <tr>
          <td style="padding:13px 15px;color:#72551f;font-size:12px;line-height:1.6;"><strong>This code expires in 15 minutes.</strong> Never share it with anyone; OLC Community will never ask you for this code.</td>
        </tr>
      </table>
      <p style="margin:0;color:#718096;font-size:12px;line-height:1.7;">If you didn't request a password reset, you can safely ignore this email. Your password won't change unless the code is used.</p>
    `,
  });
}

function passwordResetEmailText({ otp }) {
  return `RESET YOUR OLC COMMUNITY PASSWORD\n\nUse this one-time code to continue: ${otp}\n\nThis code expires in 15 minutes. Never share it with anyone; OLC Community will never ask you for this code.\n\nIf you didn't request a password reset, you can safely ignore this email. Your password won't change unless the code is used.`;
}

module.exports = {
  sendMail,
  shopApprovalEmailHtml,
  shopApprovalEmailText,
  passwordResetEmailHtml,
  passwordResetEmailText,
  getTransporter,
};
