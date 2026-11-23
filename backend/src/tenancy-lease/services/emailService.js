// External API #1: SendGrid. Failure never breaks the app (notifications stay in-app).
const sgMail = require('@sendgrid/mail');

async function sendEmail({ to, subject, text }) {
  if (!process.env.SENDGRID_API_KEY || !to) return false;
  try {
    sgMail.setApiKey(process.env.SENDGRID_API_KEY);
    await sgMail.send({ to, from: process.env.SENDGRID_FROM_EMAIL, subject, text });
    return true;
  } catch (err) {
    console.error('[SendGrid] email failed:', err.message);
    return false;
  }
}
module.exports = { sendEmail };
