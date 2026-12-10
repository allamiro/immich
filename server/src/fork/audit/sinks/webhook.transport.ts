import { createHmac } from 'node:crypto';
import { AuditRecord, AuditTransport, NonRetryableError } from 'src/fork/audit/audit-queue.js';
import { AuditWebhookConfig } from 'src/fork/config/audit.env.js';

export const WEBHOOK_SIGNATURE_HEADER = 'X-Allamiro-Signature';
export const WEBHOOK_TIMESTAMP_HEADER = 'X-Allamiro-Timestamp';

export const signWebhookBody = (secret: string, timestamp: string, body: string) =>
  `sha256=${createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex')}`;

const isRetryableStatus = (status: number) => status === 408 || status === 429 || status >= 500;

export class WebhookTransport implements AuditTransport {
  readonly name = 'webhook';

  constructor(
    private config: AuditWebhookConfig,
    private now: () => Date = () => new Date(),
  ) {}

  async write(records: AuditRecord[]): Promise<void> {
    const body = `{"events":[${records.map(({ line }) => line).join(',')}]}`;
    const timestamp = Math.floor(this.now().getTime() / 1000).toString();
    const response = await fetch(this.config.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        [WEBHOOK_TIMESTAMP_HEADER]: timestamp,
        [WEBHOOK_SIGNATURE_HEADER]: signWebhookBody(this.config.secret, timestamp, body),
      },
      body,
      redirect: 'error',
      signal: AbortSignal.timeout(this.config.timeoutMs),
    });
    await response.body?.cancel().catch(() => {});

    if (response.ok) {
      return;
    }

    const message = `webhook responded with HTTP ${response.status}`;
    throw isRetryableStatus(response.status) ? new Error(message) : new NonRetryableError(message);
  }
}
