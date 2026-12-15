/**
 * lib/mailer.ts: sends the verification and password-reset codes made by lib/codes.ts.
 *
 * Where it fits: the auth router creates one mailer with createMailer(config) and calls sendCode() after
 * issueCode(). Which transport is used depends on the environment (see createMailer below), so tests never send
 * real emails and a developer can work without an SMTP account.
 */
// nodemailer is the standard Node.js library for sending email over SMTP.
import nodemailer from 'nodemailer'
import type { Config } from '../config/env.js'
// 'signup' or 'reset': decides which email text is used.
import type { CodePurpose } from '../models/VerificationCode.js'
// Code lifetime, so the email can say how many minutes the code is valid.
import { CODE_TTL_MS } from './codes.js'

/** One email: recipient, subject and plain-text body. */
export type Mail = { to: string; subject: string; text: string }

/** Mails "sent" by an app built with NODE_ENV=test, oldest first. Tests read the codes from here; nothing leaves the process. */
export const outbox: Mail[] = []

/** What the auth routes get from createMailer. */
export type Mailer = {
  /** False in production without SMTP_URL: sign-up and password reset must answer 503 instead of losing codes. */
  available: boolean
  /** Sends one code to one address. */
  sendCode: (to: string, purpose: CodePurpose, code: string) => Promise<void>
}

// Code lifetime in whole minutes, for the email text (15).
const minutes = Math.round(CODE_TTL_MS / 60_000)

/** Writes the email for a code. Plain text only: no HTML, so no risk of injecting markup or tracking pixels. */
function compose(to: string, purpose: CodePurpose, code: string): Mail {
  // Sign-up confirmation email.
  if (purpose === 'signup') {
    return {
      to,
      subject: 'Your SMUhub confirmation code',
      text: `Hello,\n\nYour SMUhub confirmation code: ${code}\n\nIt is valid for ${minutes} minutes. If you did not create an SMUhub account, you can ignore this email.\n\nSMUhub`,
    }
  }
  // Otherwise it is a password reset email.
  return {
    to,
    subject: 'Reset your SMUhub password',
    text: `Hello,\n\nYour code to choose a new SMUhub password: ${code}\n\nIt is valid for ${minutes} minutes. If you did not ask for this, you can ignore this email: your current password still works.\n\nSMUhub`,
  }
}

/**
 * Picks how codes reach the student:
 *   test        -> kept in `outbox` (never sent)
 *   SMTP_URL    -> sent with nodemailer, plain text, from MAIL_FROM
 *   development -> printed in the server console
 *   production without SMTP_URL -> unavailable
 */
export function createMailer(config: Config): Mailer {
  // Automated tests: store the mail in memory so a test can read the code.
  if (config.env === 'test') {
    return {
      available: true,
      sendCode: async (to, purpose, code) => { outbox.push(compose(to, purpose, code)) },
    }
  }
  // Real email through the SMTP server given in SMTP_URL.
  if (config.smtpUrl) {
    // One reusable connection configuration, created once.
    const transport = nodemailer.createTransport(config.smtpUrl)
    return {
      available: true,
      sendCode: async (to, purpose, code) => { await transport.sendMail({ from: config.mailFrom, ...compose(to, purpose, code) }) },
    }
  }
  // Local development without SMTP: print the code in the terminal so the developer can copy it.
  if (config.env === 'development') {
    return {
      available: true,
      sendCode: async (to, purpose, code) => { console.log(`[mail] code for ${to}: ${code} (${purpose})`) },
    }
  }
  // Production without SMTP: we must never print codes in production logs, so the feature is turned off instead.
  console.warn('[mail] SMTP_URL is not set: sign-up and password reset will answer 503 until it is.')
  return {
    available: false,
    sendCode: async () => { throw new Error('No mail transport configured (SMTP_URL)') },
  }
}
