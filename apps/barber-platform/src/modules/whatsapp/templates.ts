export const MAX_BOT_TEMPLATE_LENGTH = 500;
export const MAX_INTERACTIVE_BODY_LENGTH = 1024;

export interface BotTemplateVars {
  cliente?: string;
  barberia?: string;
  servicio?: string;
  fecha?: string;
  hora?: string;
  enlace?: string;
}

export function normalizeColombiaWaId(rawPhone: string): string {
  const digits = rawPhone.replace(/\D/g, '');
  if (!digits) return '';
  return digits.startsWith('57') ? digits : `57${digits}`;
}

export function sanitizeBotTemplateInput(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.length > MAX_BOT_TEMPLATE_LENGTH) {
    throw new Error(`TEMPLATE_TOO_LONG:${MAX_BOT_TEMPLATE_LENGTH}`);
  }
  return trimmed;
}

export function renderBotTemplate(
  customTemplate: string | null | undefined,
  fallbackTemplate: string,
  vars: BotTemplateVars,
  maxLen: number = MAX_INTERACTIVE_BODY_LENGTH
): string {
  const source = customTemplate && customTemplate.trim().length > 0 ? customTemplate.trim() : fallbackTemplate;
  const rendered = source.replace(/\{(cliente|barberia|servicio|fecha|hora|enlace)\}/g, (_, key: keyof BotTemplateVars) => {
    return vars[key] ?? '';
  });
  return rendered.length > maxLen ? rendered.slice(0, maxLen) : rendered;
}
