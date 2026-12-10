import { getEnv } from '../../config/env';

export interface OutboundReplyButton {
  id: string;
  title: string;
}

export interface OutboundListRow {
  id: string;
  title: string;
  description?: string;
}

export interface MetaGraphTransport {
  postMessage(phoneNumberId: string, accessToken: string, payload: Record<string, unknown>): Promise<string | null>;
}

export class FetchMetaGraphTransport implements MetaGraphTransport {
  async postMessage(phoneNumberId: string, accessToken: string, payload: Record<string, unknown>): Promise<string | null> {
    const version = getEnv().META_GRAPH_API_VERSION;
    const url = `https://graph.facebook.com/${version}/${phoneNumberId}/messages`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Meta Graph API error (${res.status}): ${errText}`);
    }

    const json = (await res.json()) as { messages?: Array<{ id: string }> };
    return json.messages?.[0]?.id ?? null;
  }
}

export class WhatsAppCloudAdapter {
  constructor(private readonly transport: MetaGraphTransport = new FetchMetaGraphTransport()) {}

  async sendText(phoneNumberId: string, accessToken: string, to: string, body: string): Promise<string | null> {
    return this.transport.postMessage(phoneNumberId, accessToken, {
      messaging_product: 'whatsapp',
      to,
      type: 'text',
      text: { body },
    });
  }

  async sendReplyButtons(
    phoneNumberId: string,
    accessToken: string,
    to: string,
    bodyText: string,
    buttons: OutboundReplyButton[]
  ): Promise<string | null> {
    return this.transport.postMessage(phoneNumberId, accessToken, {
      messaging_product: 'whatsapp',
      to,
      type: 'interactive',
      interactive: {
        type: 'button',
        body: { text: bodyText },
        action: {
          buttons: buttons.slice(0, 3).map((b) => ({
            type: 'reply',
            reply: { id: b.id, title: b.title.slice(0, 20) },
          })),
        },
      },
    });
  }

  async sendListMenu(
    phoneNumberId: string,
    accessToken: string,
    to: string,
    bodyText: string,
    buttonLabel: string,
    rows: OutboundListRow[]
  ): Promise<string | null> {
    return this.transport.postMessage(phoneNumberId, accessToken, {
      messaging_product: 'whatsapp',
      to,
      type: 'interactive',
      interactive: {
        type: 'list',
        body: { text: bodyText },
        action: {
          button: buttonLabel.slice(0, 20),
          sections: [
            {
              title: 'Opciones disponibles',
              rows: rows.slice(0, 10).map((r) => ({
                id: r.id,
                title: r.title.slice(0, 24),
                ...(r.description ? { description: r.description.slice(0, 72) } : {}),
              })),
            },
          ],
        },
      },
    });
  }

  async exchangeEmbeddedSignupCode(code: string): Promise<{ accessToken: string }> {
    const env = getEnv();
    const params = new URLSearchParams({
      client_id: env.META_APP_ID,
      client_secret: env.META_APP_SECRET,
      code,
    });
    const url = `https://graph.facebook.com/${env.META_GRAPH_API_VERSION}/oauth/access_token?${params.toString()}`;
    const res = await fetch(url);
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Meta Embedded Signup token exchange failed (${res.status}): ${errText}`);
    }
    const json = (await res.json()) as { access_token?: string };
    if (!json.access_token) {
      throw new Error('Meta Embedded Signup did not return access_token');
    }
    return { accessToken: json.access_token };
  }
}
