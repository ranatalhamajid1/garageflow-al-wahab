import nodemailer from 'nodemailer';

export interface EmailSendResult {
  status: 'sent' | 'skipped_no_smtp' | 'failed';
  error?: string;
}

export function isSmtpConfigured(): boolean {
  return Boolean(
    process.env.SMTP_HOST?.trim() &&
      process.env.SMTP_USER?.trim() &&
      process.env.SMTP_PASS?.trim()
  );
}

export async function sendOptionalEmail(input: {
  to: string | null | undefined;
  subject: string;
  text: string;
}): Promise<EmailSendResult> {
  if (!input.to?.trim() || !isSmtpConfigured()) {
    return { status: 'skipped_no_smtp' };
  }

  try {
    const port = Number.parseInt(process.env.SMTP_PORT || '587', 10);
    const secure = process.env.SMTP_SECURE === 'true';
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number.isFinite(port) ? port : 587,
      secure,
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
      },
    });

    await transporter.sendMail({
      from: process.env.SMTP_FROM || 'GarageFlow <noreply@garageflow.local>',
      to: input.to.trim(),
      subject: input.subject,
      text: input.text,
    });
    return { status: 'sent' };
  } catch (error) {
    return {
      status: 'failed',
      error: error instanceof Error ? error.message : 'Unknown SMTP error',
    };
  }
}
