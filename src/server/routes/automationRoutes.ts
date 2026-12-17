import { Router } from 'express';
import { z } from 'zod';
import {
  mergeWorkshopTemplates,
  type WhatsAppLanguage,
  type WhatsAppTemplateKey,
} from '../../shared/templates.js';
import type { AutomationRuleKey } from '../../shared/types.js';
import { createAutomationEngine } from '../automation/engine.js';
import type { DatabaseDriver } from '../db/driver.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { parseBody, parsePositiveInt } from '../middleware/validate.js';
import { createAuditRepo } from '../repositories/auditRepo.js';
import { createAutomationRepo } from '../repositories/automationRepo.js';
import { createWorkshopRepo } from '../repositories/workshopRepo.js';

const updateRuleSchema = z.object({
  is_enabled: z.boolean().optional(),
  config: z.record(z.string(), z.unknown()).optional(),
});

const runSchema = z.object({
  ruleKey: z
    .enum([
      'appointment_reminder',
      'approval_followup',
      'low_stock_detection',
      'vehicle_collection_reminder',
      'outstanding_invoice',
      'service_retention',
      'daily_business_summary',
    ])
    .optional(),
});

const templateMapSchema = z.record(z.string(), z.string().max(600));
const updateTemplatesSchema = z.object({
  message_language: z.enum(['en', 'ur']).optional(),
  templates: z
    .object({
      en: templateMapSchema.optional(),
      ur: templateMapSchema.optional(),
    })
    .optional(),
});

export function createAutomationRoutes(db: DatabaseDriver) {
  const router = Router();
  const repo = createAutomationRepo(db);
  const engine = createAutomationEngine(db);
  const auditRepo = createAuditRepo(db);
  const workshopRepo = createWorkshopRepo(db);

  router.use(requireAuth);

  router.get('/templates', (req, res) => {
    const workshop = workshopRepo.getWorkshop(req.auth!.user.workshopId);
    res.json({
      message_language: workshop.message_language,
      templates: mergeWorkshopTemplates(workshop.whatsapp_templates_json),
    });
  });

  router.patch('/templates', requireRole('owner'), (req, res) => {
    const body = parseBody(updateTemplatesSchema, req.body);
    const workshop = workshopRepo.getWorkshop(req.auth!.user.workshopId);
    const merged = mergeWorkshopTemplates(workshop.whatsapp_templates_json);
    if (body.templates?.en) {
      for (const [k, v] of Object.entries(body.templates.en)) {
        if (k in merged.en && v.trim()) {
          merged.en[k as WhatsAppTemplateKey] = v.trim();
        }
      }
    }
    if (body.templates?.ur) {
      for (const [k, v] of Object.entries(body.templates.ur)) {
        if (k in merged.ur && v.trim()) {
          merged.ur[k as WhatsAppTemplateKey] = v.trim();
        }
      }
    }
    const updated = workshopRepo.updateWorkshop(workshop.id, {
      message_language: (body.message_language ?? workshop.message_language) as WhatsAppLanguage,
      whatsapp_templates_json: JSON.stringify(merged),
    });
    auditRepo.log({
      workshopId: workshop.id,
      userId: req.auth!.user.id,
      actorName: req.auth!.user.name,
      action: 'automation.templates_updated',
      entityType: 'workshop',
      entityId: workshop.id,
      details: { message_language: updated.message_language },
    });
    res.json({
      message_language: updated.message_language,
      templates: mergeWorkshopTemplates(updated.whatsapp_templates_json),
    });
  });

  router.get('/rules', (req, res) => {
    res.json({ items: repo.listRules(req.auth!.user.workshopId) });
  });

  router.patch('/rules/:ruleKey', requireRole('owner'), (req, res) => {
    const ruleKey = String(req.params.ruleKey) as AutomationRuleKey;
    const body = parseBody(updateRuleSchema, req.body);
    const rule = repo.updateRule(req.auth!.user.workshopId, ruleKey, body);
    auditRepo.log({
      workshopId: req.auth!.user.workshopId,
      userId: req.auth!.user.id,
      actorName: req.auth!.user.name,
      action: 'automation.rule_updated',
      entityType: 'automation_rule',
      details: { ruleKey, isEnabled: rule.is_enabled === 1 },
    });
    res.json({ rule });
  });

  router.post('/run', requireRole('owner', 'service_advisor'), async (req, res) => {
    const body = parseBody(runSchema, req.body ?? {});
    const workshopId = req.auth!.user.workshopId;
    if (body.ruleKey) {
      const result = await engine.runRule(workshopId, body.ruleKey, 'manual', new Date());
      res.json({ results: [result] });
      return;
    }
    const results = await engine.runAllEnabled(workshopId, 'manual', new Date());
    res.json({ results });
  });

  router.get('/runs', (req, res) => {
    const limit = Number(req.query.limit || 50);
    res.json({
      items: repo.listRuns(req.auth!.user.workshopId, Number.isFinite(limit) ? limit : 50),
    });
  });

  router.get('/notifications', (req, res) => {
    const unreadOnly = req.query.unreadOnly === 'true';
    const ruleKey = typeof req.query.ruleKey === 'string' ? req.query.ruleKey : undefined;
    const limit = Number(req.query.limit || 80);
    res.json(
      repo.listNotifications(req.auth!.user.workshopId, {
        unreadOnly,
        ruleKey,
        limit: Number.isFinite(limit) ? limit : 80,
      })
    );
  });

  router.post('/notifications/:id/read', (req, res) => {
    const id = parsePositiveInt(req.params.id, 'notification id');
    repo.markRead(req.auth!.user.workshopId, id);
    res.json({ ok: true });
  });

  router.post('/notifications/read-all', (req, res) => {
    repo.markAllRead(req.auth!.user.workshopId);
    res.json({ ok: true });
  });

  return router;
}
