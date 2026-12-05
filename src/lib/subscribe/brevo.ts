// Brevo Transactional Email API (무료 일 300통). API 키는 호출부에서 시크릿으로 주입한다.
import type { MailMessage, MailSender } from './types';

const ENDPOINT = 'https://api.brevo.com/v3/smtp/email';

export interface BrevoOptions {
  apiKey: string;
  senderEmail: string;
  senderName?: string;
  fetchImpl?: typeof fetch;
}

export function createBrevoSender(o: BrevoOptions): MailSender {
  const f = o.fetchImpl ?? fetch;
  return async (m: MailMessage) => {
    const body = {
      sender: { name: o.senderName ?? '혜택레이더', email: o.senderEmail },
      to: [{ email: m.to }],
      subject: m.subject,
      htmlContent: m.html,
      textContent: m.text,
      ...(m.headers ? { headers: m.headers } : {}),
    };
    const res = await f(ENDPOINT, {
      method: 'POST',
      headers: { 'api-key': o.apiKey, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const err = new Error(`Brevo ${res.status}`) as Error & { status: number };
      err.status = res.status;
      throw err;
    }
  };
}
