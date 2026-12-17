import fs from 'node:fs';
import { createBackupService, type BackupServiceOptions } from '../backup/backupService.js';
import { getTimezone, isDemoModeAllowed, isProduction } from '../config.js';
import type { DatabaseDriver } from '../db/driver.js';
import { getMigrationStatus } from '../db/migrator.js';
import { AppError } from '../errors.js';
import type { UserRole } from '../../shared/types.js';
import { createAuditRepo } from './auditRepo.js';
import { createWorkshopRepo, type WorkshopRow } from './workshopRepo.js';

export type FeedbackCategory =
  | 'usability'
  | 'workflow'
  | 'bug'
  | 'data'
  | 'automation'
  | 'suggestion';
export type FeedbackSeverity = 'low' | 'medium' | 'high';
export type FeedbackStatus = 'open' | 'in_review' | 'resolved' | 'deferred';

export type ReconciliationArea =
  | 'appointments'
  | 'job_cards'
  | 'repair_status'
  | 'inventory'
  | 'payments'
  | 'outstanding_balances'
  | 'staff_usability'
  | 'automation_reliability';
export type ReconciliationStatus = 'matched' | 'discrepancy_logged' | 'resolved';

export interface PilotFeedbackRow {
  id: number;
  workshop_id: number;
  submitted_by_user_id: number | null;
  submitted_by_name: string;
  submitted_by_role: UserRole;
  category: FeedbackCategory;
  module_area: string;
  severity: FeedbackSeverity;
  message: string;
  status: FeedbackStatus;
  owner_notes: string | null;
  resolved_by_user_id: number | null;
  resolved_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface PilotReconciliationRow {
  id: number;
  workshop_id: number;
  check_date: string;
  area: ReconciliationArea;
  records_checked: number;
  mismatches_found: number;
  status: ReconciliationStatus;
  notes: string | null;
  logged_by_user_id: number | null;
  logged_by_name: string;
  created_at: string;
}

export interface OwnerVerificationItem {
  key: string;
  label: string;
  verified: boolean;
  detail: string;
}

export interface ActivationGateCheck {
  key: string;
  label: string;
  passed: boolean;
  blocking: boolean;
  detail: string;
}

export interface FirstJobStepItem {
  step: number;
  label: string;
  count: number;
  completed: boolean;
}

function safeParseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function checkBackupDirWritable(dir: string): boolean {
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.accessSync(dir, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

export function createPilotRepo(db: DatabaseDriver, backupOptions: BackupServiceOptions = {}) {
  const workshopRepo = createWorkshopRepo(db);
  const auditRepo = createAuditRepo(db);
  const backupService = createBackupService(db, backupOptions);

  function evaluateOwnerVerification(workshop: WorkshopRow): OwnerVerificationItem[] {
    const hours = safeParseJson<Record<string, { open?: string; close?: string }>>(
      workshop.operating_hours_json,
      {}
    );
    const holidays = safeParseJson<string[]>(workshop.weekly_holidays_json, []);
    const activeServices = db.get<{ cnt: number; priced: number }>(
      `SELECT
         COUNT(*) AS cnt,
         SUM(CASE WHEN default_labour_paisa > 0 THEN 1 ELSE 0 END) AS priced
       FROM services_catalog
       WHERE workshop_id = ? AND is_active = 1`,
      [workshop.id]
    );
    const teamRows = db.all<{ role: UserRole; cnt: number }>(
      `SELECT role, COUNT(*) AS cnt FROM users WHERE workshop_id = ? AND is_active = 1 GROUP BY role`,
      [workshop.id]
    );
    const roleCounts = new Map<UserRole, number>(teamRows.map((r) => [r.role, r.cnt]));
    const mechanicsCount = roleCounts.get('mechanic') ?? 0;
    const totalStaff = Array.from(roleCounts.values()).reduce((sum, v) => sum + v, 0);
    const invCount =
      db.get<{ cnt: number }>(
        'SELECT COUNT(*) AS cnt FROM inventory_items WHERE workshop_id = ? AND is_active = 1',
        [workshop.id]
      )?.cnt ?? 0;
    const activeMethods =
      db.get<{ cnt: number }>(
        'SELECT COUNT(*) AS cnt FROM payment_methods WHERE workshop_id = ? AND is_active = 1',
        [workshop.id]
      )?.cnt ?? 0;

    const ownerFlag = workshop.profile_verified_by_owner === 1;
    const hasHours = Object.keys(hours).length > 0;
    const svcTotal = activeServices?.cnt ?? 0;
    const svcPriced = activeServices?.priced ?? 0;

    return [
      {
        key: 'display_name',
        label: '1. Official workshop display name',
        verified: ownerFlag && workshop.name.trim().length >= 2 && workshop.is_demo === 0,
        detail: workshop.is_demo === 1 ? 'Currently running demo workshop record' : workshop.name,
      },
      {
        key: 'physical_location',
        label: '2. Exact physical location',
        verified:
          ownerFlag &&
          workshop.address.trim().length >= 4 &&
          workshop.city.trim().length >= 2,
        detail: `${workshop.address}, ${workshop.city}`,
      },
      {
        key: 'google_maps',
        label: '3. Google Maps location',
        verified: ownerFlag && Boolean(workshop.google_maps_url && workshop.google_maps_url.trim()),
        detail: workshop.google_maps_url ? 'Confirmed link saved' : 'Not confirmed yet',
      },
      {
        key: 'telephone',
        label: '4. Current business telephone',
        verified: ownerFlag && workshop.phone.trim().length >= 7,
        detail: workshop.phone || 'Missing',
      },
      {
        key: 'whatsapp_contact',
        label: '5. WhatsApp contact',
        verified: ownerFlag && Boolean((workshop.whatsapp_phone || '').trim() || workshop.phone.trim()),
        detail: workshop.whatsapp_phone ? 'Dedicated WhatsApp saved' : workshop.phone ? 'Using primary phone' : 'Missing',
      },
      {
        key: 'operating_hours',
        label: '6. Business operating hours',
        verified: ownerFlag && hasHours,
        detail: hasHours ? `${Object.keys(hours).length} weekday schedule(s) set` : 'Not set',
      },
      {
        key: 'weekly_holidays',
        label: '7. Weekly holidays',
        verified: ownerFlag,
        detail: holidays.length > 0 ? holidays.join(', ') : 'None (7 days open)',
      },
      {
        key: 'services_provided',
        label: '8. Services actually provided',
        verified: ownerFlag && svcTotal > 0,
        detail: `${svcTotal} active service(s)`,
      },
      {
        key: 'motorcycle_support',
        label: '9. Whether motorcycle repairs are offered',
        verified: ownerFlag,
        detail: workshop.supports_motorcycles === 1 ? 'Yes (Cars + Motorcycles)' : 'Cars only',
      },
      {
        key: 'service_prices',
        label: '10. Actual service prices (PKR)',
        verified: ownerFlag && svcTotal > 0 && svcPriced > 0,
        detail: `${svcPriced}/${svcTotal} priced above PKR 0`,
      },
      {
        key: 'mechanics_count',
        label: '11. Number of mechanics',
        verified: workshop.staff_accounts_approved === 1 && mechanicsCount > 0,
        detail: `${mechanicsCount} active mechanic account(s)`,
      },
      {
        key: 'staff_roles',
        label: '12. Staff roles',
        verified: workshop.staff_accounts_approved === 1 && totalStaff >= 1,
        detail: `Owner: ${roleCounts.get('owner') ?? 0}, Advisor: ${roleCounts.get('service_advisor') ?? 0}, Mechanic: ${mechanicsCount}, Cashier: ${roleCounts.get('cashier') ?? 0}`,
      },
      {
        key: 'spare_parts_inventory',
        label: '13. Spare parts inventory',
        verified: ownerFlag && invCount > 0,
        detail: `${invCount} active part SKU(s)`,
      },
      {
        key: 'payment_methods',
        label: '14. Payment methods',
        verified: ownerFlag && activeMethods > 0,
        detail: `${activeMethods} active method(s)`,
      },
      {
        key: 'communication_preferences',
        label: '15. Customer communication preferences',
        verified: ownerFlag,
        detail: `UI: ${workshop.ui_language.toUpperCase()} · WhatsApp templates: ${workshop.message_language.toUpperCase()}`,
      },
    ];
  }

  function evaluateActivationGate(workshop: WorkshopRow): ActivationGateCheck[] {
    const ownerAccounts = db.all<{ id: number; email: string; password_hash: string }>(
      `SELECT id, email, password_hash FROM users
       WHERE workshop_id = ? AND role = 'owner' AND is_active = 1`,
      [workshop.id]
    );
    const hasStrongOwnerPasswords =
      ownerAccounts.length > 0 &&
      ownerAccounts.every(
        (u) =>
          u.password_hash.startsWith('scrypt$') &&
          !u.email.toLowerCase().endsWith('.demo') &&
          !u.email.toLowerCase().includes('@garageflow.demo')
      );

    const hours = safeParseJson<Record<string, unknown>>(workshop.operating_hours_json, {});
    const activeMethods =
      db.get<{ cnt: number }>(
        'SELECT COUNT(*) AS cnt FROM payment_methods WHERE workshop_id = ? AND is_active = 1',
        [workshop.id]
      )?.cnt ?? 0;
    const businessSettingsOk =
      workshop.name.trim().length >= 2 &&
      workshop.city.trim().length >= 2 &&
      workshop.address.trim().length >= 4 &&
      workshop.phone.trim().length >= 7 &&
      workshop.currency.trim().length >= 3 &&
      workshop.timezone.trim().length >= 3 &&
      Object.keys(hours).length > 0 &&
      activeMethods > 0;

    const demoDisabledOk = workshop.is_demo === 0 && !isDemoModeAllowed();

    const migrationStatus = getMigrationStatus(db);
    const dbIntegrity = db.checkIntegrity();
    const productionDbOk = migrationStatus.isReady && dbIntegrity.ok;

    const backupDirWritable = checkBackupDirWritable(backupService.getBackupDirPath());

    const goodBackupLogs = db.all<{ filename: string; sha256_checksum: string | null }>(
      `SELECT filename, sha256_checksum
       FROM backup_logs
       WHERE workshop_id = ? AND integrity_ok = 1 AND sha256_checksum IS NOT NULL
         AND status IN ('success', 'verified')
       ORDER BY id DESC LIMIT 10`,
      [workshop.id]
    );
    let validatedBackupName: string | null = null;
    for (const candidate of goodBackupLogs) {
      try {
        const res = backupService.validateFile(candidate.filename);
        if (res.validation.valid && res.validation.checksumMatches !== false) {
          validatedBackupName = candidate.filename;
          break;
        }
      } catch {
        // Backup file missing or unreadable on disk — keep checking older valid files
      }
    }

    return [
      {
        key: 'verified_identity',
        label: 'Verified workshop identity (Owner confirmation flag)',
        passed: workshop.profile_verified_by_owner === 1 && workshop.is_demo === 0,
        blocking: true,
        detail:
          workshop.profile_verified_by_owner === 1 && workshop.is_demo === 0
            ? 'Confirmed by owner'
            : 'Pending owner verification in Settings',
      },
      {
        key: 'owner_account',
        label: 'Owner account established',
        passed: ownerAccounts.length > 0,
        blocking: true,
        detail: `${ownerAccounts.length} active owner account(s)`,
      },
      {
        key: 'strong_owner_password',
        label: 'Strong owner credentials (no demo accounts)',
        passed: hasStrongOwnerPasswords && workshop.is_demo === 0,
        blocking: true,
        detail:
          hasStrongOwnerPasswords && workshop.is_demo === 0
            ? 'Non-demo scrypt credentials active'
            : 'Demo or unverified owner credentials detected',
      },
      {
        key: 'business_settings',
        label: 'Business settings & payment methods confirmed',
        passed: businessSettingsOk,
        blocking: true,
        detail: businessSettingsOk
          ? `${workshop.currency} · ${workshop.timezone} · ${activeMethods} payment method(s)`
          : 'Complete workshop contact, hours, and payment methods',
      },
      {
        key: 'demo_mode_disabled',
        label: 'Demo mode disabled (production lock active)',
        passed: demoDisabledOk,
        blocking: true,
        detail: demoDisabledOk
          ? 'ALLOW_DEMO_MODE disabled & non-demo database'
          : 'Demo mode is enabled; start with NODE_ENV=production or ALLOW_DEMO_MODE=false on clean DB',
      },
      {
        key: 'production_db_ready',
        label: 'Production database initialized & integrity verified',
        passed: productionDbOk,
        blocking: true,
        detail: `Schema ${migrationStatus.latestVersion ?? 'none'} · Pending ${migrationStatus.pending.length} · Integrity ${dbIntegrity.integrityResult}`,
      },
      {
        key: 'backup_location_configured',
        label: 'Backup location configured & writable',
        passed: backupDirWritable,
        blocking: true,
        detail: backupDirWritable ? 'Backup storage writable' : 'Backup directory is not writable',
      },
      {
        key: 'initial_backup_validated',
        label: 'Initial backup created & SHA-256 validated',
        passed: Boolean(validatedBackupName),
        blocking: true,
        detail: validatedBackupName
          ? `Verified snapshot: ${validatedBackupName}`
          : 'Create and validate at least one manual backup in Settings',
      },
      {
        key: 'staff_accounts_approved',
        label: 'Staff accounts reviewed & approved by Owner',
        passed: workshop.staff_accounts_approved === 1,
        blocking: true,
        detail:
          workshop.staff_accounts_approved === 1
            ? 'Approved by Owner'
            : 'Confirm staff accounts on Pilot Dashboard',
      },
      {
        key: 'permissions_verified',
        label: 'Role permissions verified across staff',
        passed: workshop.permissions_verified === 1,
        blocking: true,
        detail:
          workshop.permissions_verified === 1
            ? 'Verified by Owner'
            : 'Verify role restrictions and mark checked on Pilot Dashboard',
      },
      {
        key: 'owner_approval_recorded',
        label: 'Final Owner production activation sign-off recorded',
        passed: Boolean(workshop.owner_activation_approved_at),
        blocking: false,
        detail: workshop.owner_activation_approved_at
          ? `Approved on ${workshop.owner_activation_approved_at}`
          : 'Awaiting final owner activation confirmation',
      },
    ];
  }

  function evaluateFirstJobChecklist(workshopId: number): FirstJobStepItem[] {
    const c = (sql: string) =>
      db.get<{ cnt: number }>(sql, [workshopId])?.cnt ?? 0;

    const steps: Array<{ step: number; label: string; count: number }> = [
      { step: 1, label: 'Find or register customer', count: c('SELECT COUNT(*) AS cnt FROM customers WHERE workshop_id = ? AND is_archived = 0') },
      { step: 2, label: 'Register vehicle', count: c('SELECT COUNT(*) AS cnt FROM vehicles WHERE workshop_id = ?') },
      { step: 3, label: 'Record customer complaint on Job Card', count: c("SELECT COUNT(*) AS cnt FROM job_cards WHERE workshop_id = ? AND LENGTH(TRIM(COALESCE(customer_complaints, ''))) > 0") },
      { step: 4, label: 'Perform vehicle inspection', count: c("SELECT COUNT(*) AS cnt FROM job_cards WHERE workshop_id = ? AND LENGTH(TRIM(COALESCE(inspection_findings, ''))) > 0") },
      { step: 5, label: 'Create repair estimate', count: c('SELECT COUNT(*) AS cnt FROM estimates WHERE workshop_id = ?') },
      { step: 6, label: 'Obtain customer approval', count: c("SELECT COUNT(*) AS cnt FROM estimates WHERE workshop_id = ? AND status = 'approved'") },
      { step: 7, label: 'Assign mechanic', count: c('SELECT COUNT(*) AS cnt FROM job_cards WHERE workshop_id = ? AND assigned_mechanic_id IS NOT NULL') },
      { step: 8, label: 'Record parts and labour', count: c("SELECT COUNT(*) AS cnt FROM job_cards j WHERE j.workshop_id = ? AND (EXISTS (SELECT 1 FROM job_card_labour l WHERE l.job_card_id = j.id) OR EXISTS (SELECT 1 FROM job_card_parts p WHERE p.job_card_id = j.id))") },
      { step: 9, label: 'Update repair progress', count: c("SELECT COUNT(*) AS cnt FROM job_cards WHERE workshop_id = ? AND status IN ('in_progress', 'parts_pending', 'ready_for_collection', 'delivered')") },
      { step: 10, label: 'Complete repair (Ready / Delivered)', count: c("SELECT COUNT(*) AS cnt FROM job_cards WHERE workshop_id = ? AND status IN ('ready_for_collection', 'delivered')") },
      { step: 11, label: 'Generate invoice', count: c('SELECT COUNT(*) AS cnt FROM invoices WHERE workshop_id = ?') },
      { step: 12, label: 'Record actual payment', count: c('SELECT COUNT(*) AS cnt FROM payments WHERE workshop_id = ?') },
      { step: 13, label: 'Preserve service history (Delivered jobs)', count: c("SELECT COUNT(*) AS cnt FROM job_cards WHERE workshop_id = ? AND status = 'delivered'") },
    ];

    return steps.map((s) => ({
      ...s,
      completed: s.count > 0,
    }));
  }

  return {
    createFeedback(
      workshopId: number,
      user: { id: number; name: string; role: UserRole },
      input: {
        category: FeedbackCategory;
        module_area: string;
        severity: FeedbackSeverity;
        message: string;
      }
    ): PilotFeedbackRow {
      const res = db.run(
        `INSERT INTO pilot_feedback (
          workshop_id, submitted_by_user_id, submitted_by_name, submitted_by_role,
          category, module_area, severity, message, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open')`,
        [
          workshopId,
          user.id,
          user.name,
          user.role,
          input.category,
          input.module_area.trim(),
          input.severity,
          input.message.trim(),
        ]
      );
      return db.get<PilotFeedbackRow>('SELECT * FROM pilot_feedback WHERE id = ?', [
        Number(res.lastInsertRowid),
      ])!;
    },

    listMyFeedback(workshopId: number, userId: number): PilotFeedbackRow[] {
      return db.all<PilotFeedbackRow>(
        `SELECT * FROM pilot_feedback
         WHERE workshop_id = ? AND submitted_by_user_id = ?
         ORDER BY created_at DESC, id DESC
         LIMIT 50`,
        [workshopId, userId]
      );
    },

    listAllFeedback(workshopId: number, status?: FeedbackStatus): PilotFeedbackRow[] {
      if (status) {
        return db.all<PilotFeedbackRow>(
          `SELECT * FROM pilot_feedback
           WHERE workshop_id = ? AND status = ?
           ORDER BY created_at DESC, id DESC`,
          [workshopId, status]
        );
      }
      return db.all<PilotFeedbackRow>(
        `SELECT * FROM pilot_feedback
         WHERE workshop_id = ?
         ORDER BY created_at DESC, id DESC`,
        [workshopId]
      );
    },

    updateFeedbackStatus(
      workshopId: number,
      feedbackId: number,
      actor: { id: number; name: string },
      input: { status: FeedbackStatus; owner_notes?: string | null }
    ): PilotFeedbackRow {
      const existing = db.get<PilotFeedbackRow>(
        'SELECT * FROM pilot_feedback WHERE id = ? AND workshop_id = ?',
        [feedbackId, workshopId]
      );
      if (!existing) {
        throw new AppError(404, 'FEEDBACK_NOT_FOUND', 'Feedback item not found.');
      }
      const nextResolvedAt =
        input.status === 'resolved' || input.status === 'deferred'
          ? new Date().toISOString()
          : null;

      db.run(
        `UPDATE pilot_feedback
         SET status = ?,
             owner_notes = ?,
             resolved_by_user_id = ?,
             resolved_at = ?,
             updated_at = datetime('now')
         WHERE id = ? AND workshop_id = ?`,
        [
          input.status,
          input.owner_notes === undefined ? existing.owner_notes : input.owner_notes,
          nextResolvedAt ? actor.id : null,
          nextResolvedAt,
          feedbackId,
          workshopId,
        ]
      );

      auditRepo.log({
        workshopId,
        userId: actor.id,
        actorName: actor.name,
        action: 'pilot.feedback_updated',
        entityType: 'pilot_feedback',
        entityId: feedbackId,
        details: { status: input.status },
      });

      return db.get<PilotFeedbackRow>('SELECT * FROM pilot_feedback WHERE id = ?', [feedbackId])!;
    },

    createReconciliation(
      workshopId: number,
      actor: { id: number; name: string },
      input: {
        check_date: string;
        area: ReconciliationArea;
        records_checked: number;
        mismatches_found: number;
        status: ReconciliationStatus;
        notes?: string | null;
      }
    ): PilotReconciliationRow {
      const res = db.run(
        `INSERT INTO pilot_reconciliation_logs (
          workshop_id, check_date, area, records_checked, mismatches_found,
          status, notes, logged_by_user_id, logged_by_name
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          workshopId,
          input.check_date,
          input.area,
          input.records_checked,
          input.mismatches_found,
          input.status,
          input.notes?.trim() || null,
          actor.id,
          actor.name,
        ]
      );

      auditRepo.log({
        workshopId,
        userId: actor.id,
        actorName: actor.name,
        action: 'pilot.reconciliation_logged',
        entityType: 'pilot_reconciliation',
        entityId: Number(res.lastInsertRowid),
        details: {
          area: input.area,
          records_checked: input.records_checked,
          mismatches_found: input.mismatches_found,
          status: input.status,
        },
      });

      return db.get<PilotReconciliationRow>(
        'SELECT * FROM pilot_reconciliation_logs WHERE id = ?',
        [Number(res.lastInsertRowid)]
      )!;
    },

    listReconciliations(workshopId: number): PilotReconciliationRow[] {
      return db.all<PilotReconciliationRow>(
        `SELECT * FROM pilot_reconciliation_logs
         WHERE workshop_id = ?
         ORDER BY check_date DESC, id DESC
         LIMIT 50`,
        [workshopId]
      );
    },

    updatePilotControls(
      workshopId: number,
      actor: { id: number; name: string },
      input: Partial<{
        pilot_mode_enabled: boolean;
        staff_accounts_approved: boolean;
        permissions_verified: boolean;
      }>
    ): WorkshopRow {
      const updated = workshopRepo.updateWorkshop(workshopId, {
        pilot_mode_enabled:
          input.pilot_mode_enabled === undefined
            ? undefined
            : input.pilot_mode_enabled
              ? 1
              : 0,
        staff_accounts_approved:
          input.staff_accounts_approved === undefined
            ? undefined
            : input.staff_accounts_approved
              ? 1
              : 0,
        permissions_verified:
          input.permissions_verified === undefined
            ? undefined
            : input.permissions_verified
              ? 1
              : 0,
      });

      auditRepo.log({
        workshopId,
        userId: actor.id,
        actorName: actor.name,
        action: 'pilot.controls_updated',
        entityType: 'workshop',
        entityId: workshopId,
        details: input,
      });

      return updated;
    },

    recordProductionActivation(
      workshopId: number,
      actor: { id: number; name: string },
      ownerName: string
    ) {
      const workshop = workshopRepo.getWorkshop(workshopId);
      const gate = evaluateActivationGate(workshop);
      const blockingFailures = gate.filter((g) => g.blocking && !g.passed);

      if (blockingFailures.length > 0) {
        throw new AppError(
          409,
          'ACTIVATION_GATE_BLOCKED',
          `Cannot record production activation while ${blockingFailures.length} prerequisite check(s) remain incomplete.`,
          blockingFailures.map((f) => ({ key: f.key, label: f.label, detail: f.detail }))
        );
      }

      const updated = workshopRepo.updateWorkshop(workshopId, {
        owner_activation_approved_at: new Date().toISOString(),
        owner_activation_approved_by: ownerName.trim(),
      });

      auditRepo.log({
        workshopId,
        userId: actor.id,
        actorName: actor.name,
        action: 'pilot.production_activated',
        entityType: 'workshop',
        entityId: workshopId,
        details: {
          approvedBy: ownerName.trim(),
          approvedAt: updated.owner_activation_approved_at,
        },
      });

      return {
        workshop: updated,
        activationGate: evaluateActivationGate(updated),
      };
    },

    getPilotOverview(workshopId: number) {
      const workshop = workshopRepo.getWorkshop(workshopId);
      const ownerVerification = evaluateOwnerVerification(workshop);
      const activationGate = evaluateActivationGate(workshop);
      const prerequisites = activationGate.filter((c) => c.blocking);
      const prerequisitesPassed = prerequisites.every((c) => c.passed);
      const activated = activationGate.every((c) => c.passed);

      const feedbackRows = this.listAllFeedback(workshopId);
      const feedbackCounts = {
        open: feedbackRows.filter((f) => f.status === 'open').length,
        in_review: feedbackRows.filter((f) => f.status === 'in_review').length,
        resolved: feedbackRows.filter((f) => f.status === 'resolved').length,
        deferred: feedbackRows.filter((f) => f.status === 'deferred').length,
        total: feedbackRows.length,
      };

      const reconciliations = this.listReconciliations(workshopId);
      const firstJobChecklist = evaluateFirstJobChecklist(workshopId);

      const backupState = backupService.listBackups(workshopId);
      const latestBackup = backupState.backups[0] ?? null;

      return {
        pilotModeEnabled: workshop.pilot_mode_enabled === 1,
        profileVerifiedByOwner: workshop.profile_verified_by_owner === 1,
        staffAccountsApproved: workshop.staff_accounts_approved === 1,
        permissionsVerified: workshop.permissions_verified === 1,
        ownerActivationApprovedAt: workshop.owner_activation_approved_at,
        ownerActivationApprovedBy: workshop.owner_activation_approved_by,
        prerequisitesPassed,
        activated,
        ownerVerification,
        activationGate,
        firstJobChecklist,
        feedbackCounts,
        recentFeedback: feedbackRows.slice(0, 10),
        reconciliations,
        backupHealth: {
          autoEnabled: backupState.config.is_enabled === 1,
          scheduleHourPkt: backupState.config.schedule_hour_pkt,
          retentionDays: backupState.config.retention_days,
          lastBackupAt: backupState.config.last_backup_at,
          lastStatus: backupState.config.last_status,
          totalBackups: backupState.backups.length,
          latestBackupFilename: latestBackup?.filename ?? null,
          latestBackupChecksum: latestBackup?.sha256Checksum ?? null,
        },
      };
    },

    buildSanitizedDiagnostics(workshopId: number) {
      const workshop = workshopRepo.getWorkshop(workshopId);
      const migrationStatus = getMigrationStatus(db);
      const integrity = db.checkIntegrity();
      const activationGate = evaluateActivationGate(workshop);
      const backupState = backupService.listBackups(workshopId);

      const countOf = (sql: string) =>
        db.get<{ cnt: number }>(sql, [workshopId])?.cnt ?? 0;

      const usersByRoleRows = db.all<{ role: UserRole; cnt: number }>(
        `SELECT role, COUNT(*) AS cnt FROM users WHERE workshop_id = ? AND is_active = 1 GROUP BY role`,
        [workshopId]
      );
      const usersByRole: Record<string, number> = {
        owner: 0,
        service_advisor: 0,
        mechanic: 0,
        cashier: 0,
      };
      for (const r of usersByRoleRows) {
        usersByRole[r.role] = r.cnt;
      }

      const rules = db.all<{
        rule_key: string;
        is_enabled: number;
        last_run_at: string | null;
        last_status: string | null;
      }>(
        `SELECT rule_key, is_enabled, last_run_at, last_status
         FROM automation_rules
         WHERE workshop_id = ?
         ORDER BY rule_key ASC`,
        [workshopId]
      );

      const feedbackRows = db.all<{ status: FeedbackStatus; cnt: number }>(
        `SELECT status, COUNT(*) AS cnt FROM pilot_feedback WHERE workshop_id = ? GROUP BY status`,
        [workshopId]
      );
      const feedbackCountsByStatus: Record<string, number> = {
        open: 0,
        in_review: 0,
        resolved: 0,
        deferred: 0,
      };
      for (const f of feedbackRows) {
        feedbackCountsByStatus[f.status] = f.cnt;
      }

      // Strictly NO PII (no customer/staff names, phones, emails, addresses), NO secrets, NO file paths.
      return {
        sanitized: true,
        generatedAt: new Date().toISOString(),
        runtime: {
          nodeVersion: process.version,
          mode: isProduction() ? 'production' : 'development',
          timezone: getTimezone(),
          demoModeAllowed: isDemoModeAllowed(),
          isDemoWorkshop: workshop.is_demo === 1,
          pilotModeEnabled: workshop.pilot_mode_enabled === 1,
        },
        database: {
          schemaVersion: migrationStatus.latestVersion,
          migrationsAppliedCount: migrationStatus.applied.length,
          migrationsPendingCount: migrationStatus.pending.length,
          integrityOk: integrity.ok,
          integrityResult: integrity.integrityResult,
          foreignKeyIssues: integrity.foreignKeyIssues,
        },
        tableCounts: {
          customers: countOf('SELECT COUNT(*) AS cnt FROM customers WHERE workshop_id = ?'),
          vehicles: countOf('SELECT COUNT(*) AS cnt FROM vehicles WHERE workshop_id = ?'),
          services: countOf('SELECT COUNT(*) AS cnt FROM services_catalog WHERE workshop_id = ?'),
          appointments: countOf('SELECT COUNT(*) AS cnt FROM appointments WHERE workshop_id = ?'),
          jobCards: countOf('SELECT COUNT(*) AS cnt FROM job_cards WHERE workshop_id = ?'),
          inventoryItems: countOf('SELECT COUNT(*) AS cnt FROM inventory_items WHERE workshop_id = ?'),
          estimates: countOf('SELECT COUNT(*) AS cnt FROM estimates WHERE workshop_id = ?'),
          invoices: countOf('SELECT COUNT(*) AS cnt FROM invoices WHERE workshop_id = ?'),
          payments: countOf('SELECT COUNT(*) AS cnt FROM payments WHERE workshop_id = ?'),
          importLogs: countOf('SELECT COUNT(*) AS cnt FROM import_logs WHERE workshop_id = ?'),
          reconciliationLogs: countOf(
            'SELECT COUNT(*) AS cnt FROM pilot_reconciliation_logs WHERE workshop_id = ?'
          ),
        },
        usersByRole,
        activationGate: activationGate.map((c) => ({
          key: c.key,
          passed: c.passed,
          blocking: c.blocking,
        })),
        backups: {
          autoEnabled: backupState.config.is_enabled === 1,
          scheduleHourPkt: backupState.config.schedule_hour_pkt,
          retentionDays: backupState.config.retention_days,
          lastBackupAt: backupState.config.last_backup_at,
          lastStatus: backupState.config.last_status,
          filesCount: backupState.backups.length,
          recentFiles: backupState.backups.slice(0, 10).map((b) => ({
            filename: b.filename,
            fileSizeBytes: b.fileSizeBytes,
            sha256Checksum: b.sha256Checksum,
            triggerSource: b.triggerSource,
            status: b.status,
            integrityOk: b.integrityOk,
            schemaVersion: b.schemaVersion,
            ageDays: b.ageDays,
          })),
        },
        automations: rules.map((r) => ({
          ruleKey: r.rule_key,
          enabled: r.is_enabled === 1,
          lastRunAt: r.last_run_at,
          lastStatus: r.last_status,
        })),
        feedbackCountsByStatus,
      };
    },
  };
}
