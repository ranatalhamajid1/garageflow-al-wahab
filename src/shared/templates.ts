export type WhatsAppLanguage = 'en' | 'ur';

export type WhatsAppTemplateKey =
  | 'appointment_confirmation'
  | 'appointment_reminder'
  | 'estimate_approval'
  | 'repair_completion'
  | 'vehicle_collection'
  | 'payment_reminder'
  | 'service_followup';

export type WorkshopWhatsAppTemplates = Record<
  WhatsAppLanguage,
  Record<WhatsAppTemplateKey, string>
>;

export const WHATSAPP_TEMPLATE_META: Array<{
  key: WhatsAppTemplateKey;
  label: string;
  placeholders: string;
}> = [
  {
    key: 'appointment_confirmation',
    label: 'Appointment Confirmation',
    placeholders: '{{workshop_name}}, {{customer_name}}, {{vehicle}}, {{service}}, {{time}}',
  },
  {
    key: 'appointment_reminder',
    label: 'Appointment Reminder',
    placeholders: '{{workshop_name}}, {{customer_name}}, {{vehicle}}, {{service}}, {{time}}',
  },
  {
    key: 'estimate_approval',
    label: 'Estimate Approval Request',
    placeholders:
      '{{workshop_name}}, {{customer_name}}, {{vehicle}}, {{job_number}}, {{estimate_number}}, {{amount}}, {{approval_link}}',
  },
  {
    key: 'repair_completion',
    label: 'Repair Completion Update',
    placeholders: '{{workshop_name}}, {{customer_name}}, {{vehicle}}, {{job_number}}',
  },
  {
    key: 'vehicle_collection',
    label: 'Vehicle Collection Reminder',
    placeholders: '{{workshop_name}}, {{customer_name}}, {{vehicle}}, {{job_number}}',
  },
  {
    key: 'payment_reminder',
    label: 'Outstanding Payment Reminder',
    placeholders: '{{workshop_name}}, {{customer_name}}, {{invoice_number}}, {{balance}}, {{due_date}}',
  },
  {
    key: 'service_followup',
    label: 'Repeat Service Follow-up',
    placeholders: '{{workshop_name}}, {{customer_name}}, {{vehicle}}, {{days}}',
  },
];

export const DEFAULT_WHATSAPP_TEMPLATES: WorkshopWhatsAppTemplates = {
  en: {
    appointment_confirmation:
      'Assalam-o-Alaikum {{customer_name}}, your booking for {{vehicle}} ({{service}}) is confirmed at {{workshop_name}} for {{time}}.',
    appointment_reminder:
      'Reminder from {{workshop_name}}: {{customer_name}}, your {{service}} appointment for {{vehicle}} is scheduled at {{time}}.',
    estimate_approval:
      'Assalam-o-Alaikum {{customer_name}}, please review estimate {{estimate_number}} ({{amount}}) for {{vehicle}} ({{job_number}}) from {{workshop_name}}: {{approval_link}}',
    repair_completion:
      'Assalam-o-Alaikum {{customer_name}}, repair work on {{vehicle}} ({{job_number}}) is completed at {{workshop_name}}. Please collect at your convenience.',
    vehicle_collection:
      'Reminder from {{workshop_name}}: {{customer_name}}, your {{vehicle}} ({{job_number}}) is ready for pickup.',
    payment_reminder:
      'Assalam-o-Alaikum {{customer_name}}, invoice {{invoice_number}} (due {{due_date}}) at {{workshop_name}} has an outstanding balance of {{balance}}.',
    service_followup:
      'Assalam-o-Alaikum {{customer_name}}, it has been {{days}} days since your last visit for {{vehicle}} at {{workshop_name}}. Reply to book your routine checkup.',
  },
  ur: {
    appointment_confirmation:
      'Assalam-o-Alaikum {{customer_name}}, aap ki {{vehicle}} ki {{service}} booking {{workshop_name}} par {{time}} ke liye confirm ho gayi hai.',
    appointment_reminder:
      '{{workshop_name}} ki taraf se yaad-dihani: {{customer_name}}, aap ki {{vehicle}} ka {{service}} waqt {{time}} muqarrar hai.',
    estimate_approval:
      'Assalam-o-Alaikum {{customer_name}}, {{workshop_name}} se {{vehicle}} ({{job_number}}) ka estimate {{estimate_number}} ({{amount}}) mulahiza farmayein aur manzoori dein: {{approval_link}}',
    repair_completion:
      'Assalam-o-Alaikum {{customer_name}}, aap ki {{vehicle}} ({{job_number}}) ka kaam {{workshop_name}} par mukammal ho gaya hai. Tashreef la kar gaari wasool kar lein.',
    vehicle_collection:
      '{{workshop_name}} se ittila: {{customer_name}}, aap ki {{vehicle}} ({{job_number}}) delivery ke liye tayyar hai.',
    payment_reminder:
      'Assalam-o-Alaikum {{customer_name}}, {{workshop_name}} ki invoice {{invoice_number}} (due {{due_date}}) par baqaya raqam {{balance}} hai. Barah-e-karam adaigi kar dein.',
    service_followup:
      'Assalam-o-Alaikum {{customer_name}}, {{workshop_name}} par {{vehicle}} ki pichli service ko {{days}} din ho gaye hain. Agli routine service ke liye rabta farmayein.',
  },
};

export function mergeWorkshopTemplates(rawJson: string | null | undefined): WorkshopWhatsAppTemplates {
  let parsed: Partial<WorkshopWhatsAppTemplates> = {};
  if (rawJson) {
    try {
      parsed = JSON.parse(rawJson) as Partial<WorkshopWhatsAppTemplates>;
    } catch {
      parsed = {};
    }
  }
  return {
    en: {
      ...DEFAULT_WHATSAPP_TEMPLATES.en,
      ...(parsed.en ?? {}),
    },
    ur: {
      ...DEFAULT_WHATSAPP_TEMPLATES.ur,
      ...(parsed.ur ?? {}),
    },
  };
}

export function renderWhatsAppTemplate(
  templates: WorkshopWhatsAppTemplates,
  lang: WhatsAppLanguage,
  key: WhatsAppTemplateKey,
  vars: Record<string, string | number | null | undefined>
): string {
  const tpl = templates[lang]?.[key] || DEFAULT_WHATSAPP_TEMPLATES.en[key];
  return tpl.replace(/\{\{([a-z0-9_]+)\}\}/gi, (_m, k: string) => {
    const val = vars[k];
    return val === undefined || val === null ? '' : String(val);
  });
}
