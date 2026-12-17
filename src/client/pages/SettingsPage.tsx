import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Dialog } from '@astryxdesign/core/Dialog';
import { Divider } from '@astryxdesign/core/Divider';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Section } from '@astryxdesign/core/Section';
import { Selector } from '@astryxdesign/core/Selector';
import { Switch } from '@astryxdesign/core/Switch';
import { Table } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { DatabaseBackup, Download, KeyRound, RotateCcw, ShieldCheck } from 'lucide-react';
import { ApiClientError, api } from '../lib/api.js';
import { useAuth, type WorkshopInfo } from '../lib/auth.js';
import { formatKarachiDateTime } from '../lib/format.js';
import { ErrorBanner, LoadingPanel, PageHeader } from '../components/PageHeader.js';
import { StatusIndicator } from '../components/StatusIndicator.js';

const WEEKDAYS = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
] as const;

type Weekday = (typeof WEEKDAYS)[number];

type PaymentMethod = {
  id: number;
  code: string;
  name: string;
  instructions: string | null;
  is_active: number;
};

type AuditLog = {
  id: number;
  actor_name: string;
  action: string;
  entity_type: string;
  details_json: string | null;
  created_at: string;
};

type BackupConfig = {
  workshop_id: number;
  is_enabled: number;
  schedule_hour_pkt: number;
  retention_days: number;
  last_backup_at: string | null;
  last_status: string | null;
};

type BackupFileInfo = {
  filename: string;
  fileSizeBytes: number;
  sha256Checksum: string | null;
  createdAt: string;
  ageDays: number;
  beyondRetention: boolean;
  triggerSource: string | null;
  status: string | null;
  integrityOk: boolean | null;
  schemaVersion: string | null;
};

function safeParseJson<T>(raw: string | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function SettingsPage() {
  const { can, refreshAuth, demoModeEnabled } = useAuth();
  const isOwner = can('owner');

  const [workshop, setWorkshop] = useState<WorkshopInfo | null>(null);
  const [methods, setMethods] = useState<PaymentMethod[]>([]);
  const [smtpConfigured, setSmtpConfigured] = useState(false);
  const [demoAllowed, setDemoAllowed] = useState(false);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Workshop form
  const [name, setName] = useState('');
  const [brandTagline, setBrandTagline] = useState('Powered by GarageFlow');
  const [city, setCity] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [whatsappPhone, setWhatsappPhone] = useState('');
  const [googleMapsUrl, setGoogleMapsUrl] = useState('');
  const [email, setEmail] = useState('');
  const [logoDataUrl, setLogoDataUrl] = useState<string | null>(null);
  const [currency, setCurrency] = useState('PKR');
  const [timezone, setTimezone] = useState('Asia/Karachi');
  const [uiLang, setUiLang] = useState<'en' | 'ur'>('en');
  const [msgLang, setMsgLang] = useState<'en' | 'ur'>('en');
  const [supportsMotorcycles, setSupportsMotorcycles] = useState(false);
  const [profileVerified, setProfileVerified] = useState(false);
  const [openTime, setOpenTime] = useState('09:00');
  const [closeTime, setCloseTime] = useState('19:00');
  const [weeklyHolidays, setWeeklyHolidays] = useState<Weekday[]>(['sunday']);
  const [slotMinutes, setSlotMinutes] = useState('60');
  const [maxConcurrent, setMaxConcurrent] = useState('3');
  const [taxLabel, setTaxLabel] = useState('');
  const [taxPercent, setTaxPercent] = useState('16');
  const [dueDays, setDueDays] = useState('7');
  const [jobPrefix, setJobPrefix] = useState('JC');
  const [invoicePrefix, setInvoicePrefix] = useState('INV');
  const [estimatePrefix, setEstimatePrefix] = useState('EST');
  const [jobNext, setJobNext] = useState('1');
  const [invoiceNext, setInvoiceNext] = useState('1');
  const [estimateNext, setEstimateNext] = useState('1');
  const [saving, setSaving] = useState(false);

  // Payment method form
  const [pmCode, setPmCode] = useState('');
  const [pmName, setPmName] = useState('');
  const [pmInstr, setPmInstr] = useState('');

  // Backup & recovery state (Owner only)
  const [backupConfig, setBackupConfig] = useState<BackupConfig | null>(null);
  const [backups, setBackups] = useState<BackupFileInfo[]>([]);
  const [autoBackupEnabled, setAutoBackupEnabled] = useState(true);
  const [backupHourPkt, setBackupHourPkt] = useState('2');
  const [retentionDays, setRetentionDays] = useState('30');
  const [backupBusy, setBackupBusy] = useState(false);
  const [restoreTarget, setRestoreTarget] = useState<string | null>(null);
  const [restoreConfirmText, setRestoreConfirmText] = useState('');
  const [restoring, setRestoring] = useState(false);

  // Change password dialog
  const [pwdOpen, setPwdOpen] = useState(false);
  const [curPassword, setCurPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwdBusy, setPwdBusy] = useState(false);

  // Reset demo dialog
  const [resetOpen, setResetOpen] = useState(false);
  const [resetting, setResetting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get<{
        workshop: WorkshopInfo;
        paymentMethods: PaymentMethod[];
        smtpConfigured: boolean;
        demoModeAllowed: boolean;
      }>('/api/settings');
      setWorkshop(res.workshop);
      setMethods(res.paymentMethods);
      setSmtpConfigured(res.smtpConfigured);
      setDemoAllowed(res.demoModeAllowed);

      setName(res.workshop.name);
      setBrandTagline(res.workshop.brand_tagline || 'Powered by GarageFlow');
      setCity(res.workshop.city);
      setAddress(res.workshop.address);
      setPhone(res.workshop.phone);
      setWhatsappPhone(res.workshop.whatsapp_phone ?? '');
      setGoogleMapsUrl(res.workshop.google_maps_url ?? '');
      setEmail(res.workshop.email ?? '');
      setLogoDataUrl(res.workshop.logo_data_url ?? null);
      setCurrency(res.workshop.currency || 'PKR');
      setTimezone(res.workshop.timezone || 'Asia/Karachi');
      setUiLang(res.workshop.ui_language || 'en');
      setMsgLang(res.workshop.message_language || 'en');
      setSupportsMotorcycles(res.workshop.supports_motorcycles === 1);
      setProfileVerified(res.workshop.profile_verified_by_owner === 1);

      const parsedHours = safeParseJson<Record<string, { open: string; close: string }>>(
        res.workshop.operating_hours_json,
        {}
      );
      setOpenTime(parsedHours.monday?.open || '09:00');
      setCloseTime(parsedHours.monday?.close || '19:00');
      setWeeklyHolidays(safeParseJson<Weekday[]>(res.workshop.weekly_holidays_json, ['sunday']));
      setSlotMinutes(String(res.workshop.appointment_slot_minutes ?? 60));
      setMaxConcurrent(String(res.workshop.max_concurrent_bookings ?? 3));

      setTaxLabel(res.workshop.tax_label);
      setTaxPercent(String(res.workshop.tax_rate_bps / 100));
      setDueDays(String(res.workshop.invoice_due_days));
      setJobPrefix(res.workshop.job_prefix);
      setInvoicePrefix(res.workshop.invoice_prefix);
      setEstimatePrefix(res.workshop.estimate_prefix);
      setJobNext(String(res.workshop.job_next_number ?? 1));
      setInvoiceNext(String(res.workshop.invoice_next_number ?? 1));
      setEstimateNext(String(res.workshop.estimate_next_number ?? 1));

      if (can('owner')) {
        const [logsRes, backupRes] = await Promise.all([
          api.get<{ items: AuditLog[] }>('/api/settings/audit-logs?limit=40'),
          api.get<{ config: BackupConfig; backups: BackupFileInfo[] }>('/api/backups'),
        ]);
        setAuditLogs(logsRes.items);
        setBackupConfig(backupRes.config);
        setBackups(backupRes.backups);
        setAutoBackupEnabled(backupRes.config.is_enabled === 1);
        setBackupHourPkt(String(backupRes.config.schedule_hour_pkt));
        setRetentionDays(String(backupRes.config.retention_days));
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load settings.');
    } finally {
      setLoading(false);
    }
  }, [can]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleLogoUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setError('Logo must be PNG, JPEG, or WebP.');
      return;
    }
    if (file.size > 256 * 1024) {
      setError('Logo image must be 256 KB or smaller.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setLogoDataUrl(String(reader.result || ''));
    reader.readAsDataURL(file);
  };

  const toggleHoliday = (day: Weekday, checked: boolean) => {
    setWeeklyHolidays((prev) =>
      checked ? (prev.includes(day) ? prev : [...prev, day]) : prev.filter((d) => d !== day)
    );
  };

  const handleSaveWorkshop = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const bps = Math.round((Number.parseFloat(taxPercent || '0') || 0) * 100);
      const operatingHours: Record<string, { open: string; close: string }> = {};
      for (const d of WEEKDAYS) {
        operatingHours[d] = { open: openTime || '09:00', close: closeTime || '19:00' };
      }

      await api.patch('/api/settings/workshop', {
        name,
        brand_tagline: brandTagline,
        city,
        address,
        phone,
        whatsapp_phone: whatsappPhone.trim() || null,
        google_maps_url: googleMapsUrl.trim() || null,
        email: email.trim() || null,
        logo_data_url: logoDataUrl,
        currency,
        timezone,
        ui_language: uiLang,
        message_language: msgLang,
        supports_motorcycles: supportsMotorcycles,
        profile_verified_by_owner: profileVerified,
        operating_hours: operatingHours,
        weekly_holidays: weeklyHolidays,
        appointment_slot_minutes: Number.parseInt(slotMinutes || '60', 10) || 60,
        max_concurrent_bookings: Number.parseInt(maxConcurrent || '3', 10) || 3,
        tax_label: taxLabel,
        tax_rate_bps: bps,
        job_prefix: jobPrefix,
        invoice_prefix: invoicePrefix,
        estimate_prefix: estimatePrefix,
        job_next_number: Number.parseInt(jobNext || '1', 10) || 1,
        invoice_next_number: Number.parseInt(invoiceNext || '1', 10) || 1,
        estimate_next_number: Number.parseInt(estimateNext || '1', 10) || 1,
        invoice_due_days: Number.parseInt(dueDays || '7', 10),
      });
      await refreshAuth();
      setNotice('Workshop profile, operating hours, and tax settings saved.');
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to save settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddMethod = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await api.post('/api/settings/payment-methods', {
        code: pmCode,
        name: pmName,
        instructions: pmInstr.trim() || null,
      });
      setPmCode('');
      setPmName('');
      setPmInstr('');
      setNotice('Payment method added.');
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to add payment method.');
    }
  };

  const handleToggleMethod = async (m: PaymentMethod, active: boolean) => {
    await api.patch(`/api/settings/payment-methods/${m.id}`, { is_active: active });
    await load();
  };

  const handleSaveBackupConfig = async (e: FormEvent) => {
    e.preventDefault();
    setBackupBusy(true);
    setError(null);
    try {
      await api.patch('/api/backups/config', {
        is_enabled: autoBackupEnabled,
        schedule_hour_pkt: Number.parseInt(backupHourPkt || '2', 10),
        retention_days: Number.parseInt(retentionDays || '30', 10),
      });
      setNotice('Backup schedule and retention policy updated.');
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to update backup config.');
    } finally {
      setBackupBusy(false);
    }
  };

  const handleCreateBackup = async () => {
    setBackupBusy(true);
    setError(null);
    try {
      const res = await api.post<{ backup: { filename: string } }>('/api/backups');
      setNotice(`Backup created & verified: ${res.backup.filename}`);
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Backup creation failed.');
    } finally {
      setBackupBusy(false);
    }
  };

  const handleValidateBackup = async (filename: string) => {
    setBackupBusy(true);
    setError(null);
    try {
      const res = await api.post<{
        filename: string;
        validation: {
          valid: boolean;
          integrityResult: string;
          foreignKeyIssues: number;
          checksumMatches?: boolean | null;
          checksum?: string;
          error?: string;
        };
      }>(`/api/backups/${encodeURIComponent(filename)}/validate`);
      if (res.validation.valid) {
        const shaNote =
          res.validation.checksumMatches === true
            ? ', SHA-256 checksum verified'
            : res.validation.checksum
              ? `, SHA-256 ${res.validation.checksum.slice(0, 12)}...`
              : '';
        setNotice(
          `Verified ${res.filename}: integrity=${res.validation.integrityResult}, foreign keys ok${shaNote}.`
        );
      } else {
        setError(res.validation.error || `Backup ${res.filename} failed integrity verification.`);
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Validation failed.');
    } finally {
      setBackupBusy(false);
    }
  };

  const handleConfirmRestore = async () => {
    if (!restoreTarget) return;
    setRestoring(true);
    setError(null);
    try {
      const res = await api.post<{ restoredFilename: string; preRestoreFilename: string }>(
        `/api/backups/${encodeURIComponent(restoreTarget)}/restore`,
        { confirmation: restoreConfirmText }
      );
      setRestoreTarget(null);
      setRestoreConfirmText('');
      await refreshAuth();
      setNotice(
        `Database restored cleanly from ${res.restoredFilename}. Safety pre-restore backup preserved as ${res.preRestoreFilename}.`
      );
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Backup restoration failed.');
    } finally {
      setRestoring(false);
    }
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    setPwdBusy(true);
    setError(null);
    try {
      await api.post('/api/auth/change-password', {
        current_password: curPassword,
        new_password: newPassword,
      });
      setPwdOpen(false);
      setCurPassword('');
      setNewPassword('');
      setNotice('Your password has been updated and other sessions have been signed out.');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to change password.');
    } finally {
      setPwdBusy(false);
    }
  };

  const handleResetDemo = async () => {
    setResetting(true);
    setError(null);
    try {
      await api.post('/api/settings/reset-demo');
      setResetOpen(false);
      await refreshAuth();
      setNotice('Demo workshop database has been reset to its initial state.');
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Demo reset failed.');
    } finally {
      setResetting(false);
    }
  };

  if (loading && !workshop) return <LoadingPanel label="Loading workshop settings..." />;

  const showResetDemo = isOwner && demoAllowed && demoModeEnabled && workshop?.is_demo === 1;

  return (
    <VStack gap={4}>
      <PageHeader
        title="Workshop Settings"
        subtitle="Configure workshop profile, operating hours, tax & numbering, security, and SQLite backup recovery."
        actions={
          <>
            <Button
              label="Change My Password"
              size="sm"
              variant="secondary"
              icon={<KeyRound size={14} />}
              onClick={() => setPwdOpen(true)}
            />
            {showResetDemo ? (
              <Button
                label="Reset Demo Data"
                size="sm"
                variant="destructive"
                icon={<RotateCcw size={14} />}
                onClick={() => setResetOpen(true)}
              />
            ) : null}
          </>
        }
      />

      {notice ? (
        <Banner status="success" title={notice} isDismissable onDismiss={() => setNotice(null)} />
      ) : null}
      {error ? <ErrorBanner message={error} onRetry={load} /> : null}

      <Grid columns={{ minWidth: 340, max: 2 }} gap={4}>
        <Card padding={4}>
          <form onSubmit={handleSaveWorkshop}>
            <VStack gap={3}>
              <Heading level={3}>Workshop Profile, Hours &amp; Tax</Heading>
              <TextInput
                label="Workshop Name"
                isDisabled={!isOwner}
                value={name}
                onChange={setName}
                isRequired
              />
              <TextInput
                label="Brand Tagline"
                isDisabled={!isOwner}
                value={brandTagline}
                onChange={setBrandTagline}
              />
              <HStack gap={2} wrap="wrap">
                <VStack width={190}>
                  <Selector
                    label="Default UI Language"
                    isDisabled={!isOwner}
                    value={uiLang}
                    onChange={(v) => setUiLang((v as 'en' | 'ur') || 'en')}
                    options={[
                      { value: 'en', label: 'English' },
                      { value: 'ur', label: 'Urdu-Friendly' },
                    ]}
                  />
                </VStack>
                <VStack width={210}>
                  <Selector
                    label="WhatsApp Message Language"
                    isDisabled={!isOwner}
                    value={msgLang}
                    onChange={(v) => setMsgLang((v as 'en' | 'ur') || 'en')}
                    options={[
                      { value: 'en', label: 'English' },
                      { value: 'ur', label: 'Urdu-Friendly' },
                    ]}
                  />
                </VStack>
              </HStack>
              <HStack gap={3} wrap="wrap">
                <Switch
                  label="Motorcycle repairs offered"
                  isDisabled={!isOwner}
                  value={supportsMotorcycles}
                  onChange={setSupportsMotorcycles}
                />
                <Switch
                  label="Business info verified by owner"
                  isDisabled={!isOwner}
                  value={profileVerified}
                  onChange={setProfileVerified}
                />
              </HStack>
              <HStack gap={2} wrap="wrap">
                <VStack width={180}>
                  <TextInput
                    label="City"
                    isDisabled={!isOwner}
                    value={city}
                    onChange={setCity}
                    isRequired
                  />
                </VStack>
                <VStack width={200}>
                  <TextInput
                    label="Primary Phone"
                    isDisabled={!isOwner}
                    value={phone}
                    onChange={setPhone}
                    isRequired
                  />
                </VStack>
                <VStack width={200}>
                  <TextInput
                    label="WhatsApp Contact Number"
                    isOptional
                    isDisabled={!isOwner}
                    value={whatsappPhone}
                    onChange={setWhatsappPhone}
                    placeholder="e.g. 03XX-XXXXXXX"
                  />
                </VStack>
              </HStack>
              <TextInput
                label="Google Maps Location Link"
                isOptional
                isDisabled={!isOwner}
                value={googleMapsUrl}
                onChange={setGoogleMapsUrl}
                placeholder="https://maps.app.goo.gl/..."
              />
              <TextInput
                label="Address"
                isDisabled={!isOwner}
                value={address}
                onChange={setAddress}
                isRequired
              />
              <TextInput
                label="Workshop Email"
                type="email"
                isOptional
                isDisabled={!isOwner}
                value={email}
                onChange={setEmail}
              />
              <VStack gap={1}>
                <Text type="label" size="sm" weight="medium">
                  Workshop Logo (PNG/JPEG/WebP, max 256 KB)
                </Text>
                {isOwner ? (
                  <input type="file" accept="image/png,image/jpeg,image/webp" onChange={handleLogoUpload} />
                ) : null}
                {logoDataUrl ? (
                  <HStack gap={2} vAlign="center">
                    <img
                      src={logoDataUrl}
                      alt="Workshop logo"
                      style={{ height: 42, width: 42, objectFit: 'contain', borderRadius: 4 }}
                    />
                    {isOwner ? (
                      <Button
                        label="Remove Logo"
                        size="sm"
                        variant="ghost"
                        onClick={() => setLogoDataUrl(null)}
                      />
                    ) : null}
                  </HStack>
                ) : (
                  <Text type="supporting" size="xsm" color="secondary">
                    No custom logo uploaded.
                  </Text>
                )}
              </VStack>
              <HStack gap={2} wrap="wrap">
                <VStack width={110}>
                  <TextInput
                    label="Currency"
                    isDisabled={!isOwner}
                    value={currency}
                    onChange={setCurrency}
                  />
                </VStack>
                <VStack width={170}>
                  <TextInput
                    label="Timezone"
                    isDisabled={!isOwner}
                    value={timezone}
                    onChange={setTimezone}
                  />
                </VStack>
                <VStack width={100}>
                  <TextInput
                    label="Open"
                    isDisabled={!isOwner}
                    value={openTime}
                    onChange={setOpenTime}
                  />
                </VStack>
                <VStack width={100}>
                  <TextInput
                    label="Close"
                    isDisabled={!isOwner}
                    value={closeTime}
                    onChange={setCloseTime}
                  />
                </VStack>
              </HStack>
              <VStack gap={1}>
                <Text type="label" size="sm" weight="medium">
                  Weekly Holidays
                </Text>
                <HStack gap={2} wrap="wrap">
                  {WEEKDAYS.map((day) => (
                    <Switch
                      key={day}
                      label={day.slice(0, 3).toUpperCase()}
                      isDisabled={!isOwner}
                      value={weeklyHolidays.includes(day)}
                      onChange={(checked) => toggleHoliday(day, checked)}
                    />
                  ))}
                </HStack>
              </VStack>
              <HStack gap={2} wrap="wrap">
                <VStack width={130}>
                  <TextInput
                    label="Slot (Min)"
                    inputMode="numeric"
                    isDisabled={!isOwner}
                    value={slotMinutes}
                    onChange={setSlotMinutes}
                  />
                </VStack>
                <VStack width={140}>
                  <TextInput
                    label="Max Concurrent"
                    inputMode="numeric"
                    isDisabled={!isOwner}
                    value={maxConcurrent}
                    onChange={setMaxConcurrent}
                  />
                </VStack>
              </HStack>
              <Divider />
              <HStack gap={2} wrap="wrap">
                <VStack width={120}>
                  <TextInput
                    label="Tax Label"
                    isDisabled={!isOwner}
                    value={taxLabel}
                    onChange={setTaxLabel}
                  />
                </VStack>
                <VStack width={100}>
                  <TextInput
                    label="Tax (%)"
                    inputMode="decimal"
                    isDisabled={!isOwner}
                    value={taxPercent}
                    onChange={setTaxPercent}
                  />
                </VStack>
                <VStack width={100}>
                  <TextInput
                    label="Due Days"
                    inputMode="numeric"
                    isDisabled={!isOwner}
                    value={dueDays}
                    onChange={setDueDays}
                  />
                </VStack>
              </HStack>
              <HStack gap={2} wrap="wrap">
                <VStack width={110}>
                  <TextInput
                    label="Job Prefix"
                    isDisabled={!isOwner}
                    value={jobPrefix}
                    onChange={setJobPrefix}
                  />
                </VStack>
                <VStack width={110}>
                  <TextInput
                    label="Next Job #"
                    inputMode="numeric"
                    isDisabled={!isOwner}
                    value={jobNext}
                    onChange={setJobNext}
                  />
                </VStack>
                <VStack width={110}>
                  <TextInput
                    label="Inv Prefix"
                    isDisabled={!isOwner}
                    value={invoicePrefix}
                    onChange={setInvoicePrefix}
                  />
                </VStack>
                <VStack width={110}>
                  <TextInput
                    label="Next Inv #"
                    inputMode="numeric"
                    isDisabled={!isOwner}
                    value={invoiceNext}
                    onChange={setInvoiceNext}
                  />
                </VStack>
                <VStack width={110}>
                  <TextInput
                    label="Est Prefix"
                    isDisabled={!isOwner}
                    value={estimatePrefix}
                    onChange={setEstimatePrefix}
                  />
                </VStack>
                <VStack width={110}>
                  <TextInput
                    label="Next Est #"
                    inputMode="numeric"
                    isDisabled={!isOwner}
                    value={estimateNext}
                    onChange={setEstimateNext}
                  />
                </VStack>
              </HStack>
              {isOwner ? (
                <Button
                  type="submit"
                  variant="primary"
                  label={saving ? 'Saving...' : 'Save Settings'}
                  isLoading={saving}
                />
              ) : null}
            </VStack>
          </form>
        </Card>

        <Card padding={4}>
          <VStack gap={3}>
            <Heading level={3}>Payment Methods &amp; Channels</Heading>
            <Banner
              status={smtpConfigured ? 'success' : 'info'}
              title={smtpConfigured ? 'SMTP Email Active' : 'SMTP Email Not Configured'}
              description={
                smtpConfigured
                  ? 'Optional SMTP dispatch is configured via environment variables.'
                  : 'Set SMTP_HOST, SMTP_PORT, SMTP_USER, and SMTP_PASS in .env to enable automated email alerts.'
              }
            />
            <Table
              data={methods}
              idKey="id"
              density="compact"
              columns={[
                {
                  key: 'name',
                  header: 'Method',
                  renderCell: (m) => (
                    <VStack gap={0}>
                      <Text size="sm" weight="medium">
                        {m.name}
                      </Text>
                      <Text type="supporting" size="xsm" color="secondary">
                        {m.code} {m.instructions ? `· ${m.instructions}` : ''}
                      </Text>
                    </VStack>
                  ),
                },
                {
                  key: 'is_active',
                  header: 'Active',
                  align: 'end',
                  renderCell: (m) => (
                    <Switch
                      label={m.name}
                      isLabelHidden
                      isDisabled={!isOwner}
                      value={m.is_active === 1}
                      onChange={(checked) => handleToggleMethod(m, checked)}
                    />
                  ),
                },
              ]}
            />
            {isOwner ? (
              <form onSubmit={handleAddMethod}>
                <VStack gap={2}>
                  <HStack gap={2} wrap="wrap">
                    <VStack width={140}>
                      <TextInput
                        label="Code"
                        value={pmCode}
                        onChange={setPmCode}
                        placeholder="sadapay"
                        isRequired
                      />
                    </VStack>
                    <VStack width={220}>
                      <TextInput
                        label="Display Name"
                        value={pmName}
                        onChange={setPmName}
                        placeholder="SadaPay Transfer"
                        isRequired
                      />
                    </VStack>
                  </HStack>
                  <TextInput
                    label="Instructions"
                    isOptional
                    value={pmInstr}
                    onChange={setPmInstr}
                  />
                  <Button type="submit" label="Add Payment Method" size="sm" variant="secondary" />
                </VStack>
              </form>
            ) : null}
          </VStack>
        </Card>
      </Grid>

      {isOwner && backupConfig ? (
        <Section padding={4}>
          <VStack gap={4}>
            <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
              <VStack gap={0.5}>
                <Heading level={3}>Database Backup &amp; Recovery</Heading>
                <Text type="supporting" color="secondary">
                  SQLite-consistent online snapshots (`node:sqlite` backup). Existing backups are never auto-deleted, and restores always create a pre-restore safety snapshot first.
                </Text>
              </VStack>
              <Button
                label={backupBusy ? 'Creating Backup...' : 'Create Backup Now'}
                variant="primary"
                size="sm"
                icon={<DatabaseBackup size={14} />}
                isLoading={backupBusy}
                onClick={handleCreateBackup}
              />
            </HStack>

            <form onSubmit={handleSaveBackupConfig}>
              <HStack gap={3} wrap="wrap" vAlign="end">
                <Switch
                  label="Automatic Daily Backup"
                  value={autoBackupEnabled}
                  onChange={setAutoBackupEnabled}
                />
                <VStack width={180}>
                  <Selector
                    label="Daily Hour (PKT)"
                    value={backupHourPkt}
                    onChange={(v) => setBackupHourPkt(v || '2')}
                    options={Array.from({ length: 24 }, (_, h) => ({
                      value: String(h),
                      label: `${String(h).padStart(2, '0')}:00 PKT`,
                    }))}
                  />
                </VStack>
                <VStack width={160}>
                  <TextInput
                    label="Retention Advisory (Days)"
                    inputMode="numeric"
                    value={retentionDays}
                    onChange={setRetentionDays}
                  />
                </VStack>
                <Button
                  type="submit"
                  label="Save Backup Policy"
                  size="sm"
                  variant="secondary"
                  isLoading={backupBusy}
                />
              </HStack>
            </form>

            {backups.length === 0 ? (
              <Banner
                status="info"
                title="No backups recorded yet"
                description="Click Create Backup Now to capture your first verified SQLite snapshot."
              />
            ) : (
              <Table
                data={backups}
                idKey="filename"
                density="compact"
                columns={[
                  {
                    key: 'filename',
                    header: 'Backup File',
                    renderCell: (b) => (
                      <VStack gap={0}>
                        <Text size="sm" weight="medium" hasTabularNumbers>
                          {b.filename}
                        </Text>
                        <Text type="supporting" size="xsm" color="secondary" hasTabularNumbers>
                          {b.schemaVersion ? `Schema ${b.schemaVersion}` : 'SQLite snapshot'}
                          {b.sha256Checksum ? ` · SHA ${b.sha256Checksum.slice(0, 10)}...` : ''}
                          {b.beyondRetention ? ` · Older than ${retentionDays}d advisory` : ''}
                        </Text>
                      </VStack>
                    ),
                  },
                  {
                    key: 'createdAt',
                    header: 'Created (PKT)',
                    renderCell: (b) => (
                      <Text type="supporting" size="xsm" hasTabularNumbers>
                        {formatKarachiDateTime(b.createdAt)}
                      </Text>
                    ),
                  },
                  {
                    key: 'fileSizeBytes',
                    header: 'Size',
                    align: 'end',
                    renderCell: (b) => <Text hasTabularNumbers>{formatBytes(b.fileSizeBytes)}</Text>,
                  },
                  {
                    key: 'triggerSource',
                    header: 'Source',
                    renderCell: (b) => <Text size="sm">{b.triggerSource || 'manual'}</Text>,
                  },
                  {
                    key: 'status',
                    header: 'Integrity',
                    renderCell: (b) => (
                      <StatusIndicator status={b.integrityOk ? 'completed' : 'pending'} />
                    ),
                  },
                  {
                    key: 'actions',
                    header: 'Actions',
                    align: 'end',
                    renderCell: (b) => (
                      <HStack gap={1} hAlign="end">
                        <Button
                          label="Validate"
                          size="sm"
                          variant="ghost"
                          icon={<ShieldCheck size={13} />}
                          onClick={() => handleValidateBackup(b.filename)}
                        />
                        <Button
                          label="Download"
                          size="sm"
                          variant="ghost"
                          icon={<Download size={13} />}
                          href={`/api/backups/${encodeURIComponent(b.filename)}/download`}
                        />
                        <Button
                          label="Restore"
                          size="sm"
                          variant="destructive"
                          onClick={() => {
                            setRestoreConfirmText('');
                            setRestoreTarget(b.filename);
                          }}
                        />
                      </HStack>
                    ),
                  },
                ]}
              />
            )}
          </VStack>
        </Section>
      ) : null}

      {auditLogs.length > 0 ? (
        <Section padding={4}>
          <VStack gap={3}>
            <Heading level={3}>Recent Audit Log</Heading>
            <Table
              data={auditLogs}
              idKey="id"
              density="compact"
              columns={[
                {
                  key: 'created_at',
                  header: 'Time (PKT)',
                  renderCell: (l) => (
                    <Text type="supporting" size="xsm" hasTabularNumbers>
                      {formatKarachiDateTime(l.created_at)}
                    </Text>
                  ),
                },
                { key: 'actor_name', header: 'Actor' },
                { key: 'action', header: 'Action' },
                { key: 'entity_type', header: 'Resource' },
              ]}
            />
          </VStack>
        </Section>
      ) : null}

      <Dialog isOpen={pwdOpen} onOpenChange={setPwdOpen} width={440} purpose="form">
        <form onSubmit={handleChangePassword}>
          <VStack gap={3} padding={4}>
            <Heading level={2}>Change Your Password</Heading>
            <Text type="supporting" color="secondary">
              Use at least 10 characters with uppercase, lowercase, a digit, and a symbol. Changing your password signs out all other active devices.
            </Text>
            <TextInput
              label="Current Password"
              type="password"
              value={curPassword}
              onChange={setCurPassword}
              isRequired
            />
            <TextInput
              label="New Strong Password"
              type="password"
              value={newPassword}
              onChange={setNewPassword}
              isRequired
            />
            <HStack hAlign="end" gap={2}>
              <Button label="Cancel" variant="secondary" onClick={() => setPwdOpen(false)} />
              <Button
                type="submit"
                variant="primary"
                label={pwdBusy ? 'Updating...' : 'Update Password'}
                isLoading={pwdBusy}
              />
            </HStack>
          </VStack>
        </form>
      </Dialog>

      <Dialog
        isOpen={restoreTarget !== null}
        onOpenChange={(open) => {
          if (!open) setRestoreTarget(null);
        }}
        width={480}
        purpose="required"
      >
        <VStack gap={3} padding={4}>
          <Heading level={2}>Confirm Database Restoration</Heading>
          <Text type="body" color="secondary">
            Restoring <strong>{restoreTarget}</strong> replaces the live database after creating an automatic safety pre-restore backup and checking SQLite integrity. If verification fails, the live database automatically rolls back.
          </Text>
          <TextInput
            label="Type RESTORE to confirm"
            value={restoreConfirmText}
            onChange={setRestoreConfirmText}
            placeholder="RESTORE"
            isRequired
          />
          <HStack hAlign="end" gap={2}>
            <Button label="Cancel" variant="secondary" onClick={() => setRestoreTarget(null)} />
            <Button
              label={restoring ? 'Restoring...' : 'Restore Database'}
              variant="destructive"
              isDisabled={restoreConfirmText.trim() !== 'RESTORE'}
              isLoading={restoring}
              onClick={handleConfirmRestore}
            />
          </HStack>
        </VStack>
      </Dialog>

      <Dialog isOpen={resetOpen} onOpenChange={setResetOpen} width={440} purpose="required">
        <VStack gap={3} padding={4}>
          <Heading level={2}>Reset Demo Workshop Data?</Heading>
          <Text type="body" color="secondary">
            This restores all demo customers, vehicles, appointments, job cards, parts inventory,
            invoices, and notifications back to the initial sample dataset.
          </Text>
          <HStack hAlign="end" gap={2}>
            <Button label="Cancel" variant="secondary" onClick={() => setResetOpen(false)} />
            <Button
              label={resetting ? 'Resetting...' : 'Reset Demo Data'}
              variant="destructive"
              isLoading={resetting}
              onClick={handleResetDemo}
            />
          </HStack>
        </VStack>
      </Dialog>
    </VStack>
  );
}
