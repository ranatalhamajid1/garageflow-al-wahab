import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Section } from '@astryxdesign/core/Section';
import { Selector } from '@astryxdesign/core/Selector';
import { Switch } from '@astryxdesign/core/Switch';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { Table } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { VStack } from '@astryxdesign/core/VStack';
import { CheckCheck, MessageCircle, Play, Save } from 'lucide-react';
import {
  DEFAULT_WHATSAPP_TEMPLATES,
  WHATSAPP_TEMPLATE_META,
  type WhatsAppLanguage,
  type WorkshopWhatsAppTemplates,
} from '../../shared/templates.js';
import type { AutomationRuleKey } from '../../shared/types.js';
import { ApiClientError, api } from '../lib/api.js';
import { useAuth } from '../lib/auth.js';
import { formatKarachiDateTime } from '../lib/format.js';
import { ErrorBanner, LoadingPanel, PageHeader } from '../components/PageHeader.js';
import { StatusIndicator } from '../components/StatusIndicator.js';

type NotificationItem = {
  id: number;
  rule_key: string;
  severity: string;
  title: string;
  message: string;
  whatsapp_url: string | null;
  email_status: string;
  is_read: number;
  created_at: string;
};

type AutomationRule = {
  id: number;
  rule_key: AutomationRuleKey;
  name: string;
  description: string;
  is_enabled: number;
  config_json: string;
  last_run_at: string | null;
  last_status: string | null;
};

type AutomationRun = {
  id: number;
  rule_key: string;
  trigger_source: string;
  status: string;
  items_processed: number;
  notifications_created: number;
  error_message: string | null;
  started_at: string;
  finished_at: string;
};

export function AutomationsPage() {
  const { can } = useAuth();
  const isOwner = can('owner');
  const canRun = can('owner', 'service_advisor');

  const [tab, setTab] = useState<'notifications' | 'rules' | 'runs' | 'templates'>('notifications');
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [rules, setRules] = useState<AutomationRule[]>([]);
  const [runs, setRuns] = useState<AutomationRun[]>([]);

  const [messageLang, setMessageLang] = useState<WhatsAppLanguage>('en');
  const [editLang, setEditLang] = useState<WhatsAppLanguage>('en');
  const [templates, setTemplates] = useState<WorkshopWhatsAppTemplates>(DEFAULT_WHATSAPP_TEMPLATES);
  const [savingTpl, setSavingTpl] = useState(false);

  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [notifRes, rulesRes, runsRes, tplRes] = await Promise.all([
        api.get<{ items: NotificationItem[]; unreadCount: number }>('/api/automations/notifications'),
        api.get<{ items: AutomationRule[] }>('/api/automations/rules'),
        api.get<{ items: AutomationRun[] }>('/api/automations/runs?limit=60'),
        api.get<{ message_language: WhatsAppLanguage; templates: WorkshopWhatsAppTemplates }>(
          '/api/automations/templates'
        ),
      ]);
      setNotifications(notifRes.items);
      setUnreadCount(notifRes.unreadCount);
      setRules(rulesRes.items);
      setRuns(runsRes.items);
      setMessageLang(tplRes.message_language);
      setTemplates(tplRes.templates);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load automations.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleRunAll = async (ruleKey?: AutomationRuleKey) => {
    setRunning(true);
    setError(null);
    try {
      const res = await api.post<{
        results: Array<{ ruleKey: string; notificationsCreated: number; status: string }>;
      }>('/api/automations/run', ruleKey ? { ruleKey } : {});
      const created = res.results.reduce((s, r) => s + r.notificationsCreated, 0);
      setNotice(
        ruleKey
          ? `Executed ${ruleKey} (${created} new alert${created === 1 ? '' : 's'} created).`
          : `Executed all enabled rules (${created} new alert${created === 1 ? '' : 's'} created).`
      );
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Automation run failed.');
    } finally {
      setRunning(false);
    }
  };

  const handleToggleRule = async (rule: AutomationRule, enabled: boolean) => {
    setError(null);
    try {
      await api.patch(`/api/automations/rules/${rule.rule_key}`, { is_enabled: enabled });
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to update rule.');
    }
  };

  const handleMarkRead = async (id: number) => {
    await api.post(`/api/automations/notifications/${id}/read`);
    await load();
  };

  const handleMarkAllRead = async () => {
    await api.post('/api/automations/notifications/read-all');
    await load();
  };

  const handleSaveTemplates = async (e: FormEvent) => {
    e.preventDefault();
    setSavingTpl(true);
    setError(null);
    try {
      await api.patch('/api/automations/templates', {
        message_language: messageLang,
        templates,
      });
      setNotice('Customer WhatsApp message templates and language saved.');
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to save templates.');
    } finally {
      setSavingTpl(false);
    }
  };

  return (
    <VStack gap={4}>
      <PageHeader
        title="Rule-Based Automations"
        subtitle="Deterministic Asia/Karachi scheduler, idempotent alerts, customizable EN/Urdu WhatsApp click-to-chat links, and optional SMTP dispatch."
        actions={
          <>
            {unreadCount > 0 ? (
              <Button
                label="Mark All Read"
                size="sm"
                variant="secondary"
                icon={<CheckCheck size={14} />}
                onClick={handleMarkAllRead}
              />
            ) : null}
            {canRun ? (
              <Button
                label={running ? 'Running Rules...' : 'Run All Rules Now'}
                size="sm"
                variant="primary"
                icon={<Play size={14} />}
                isLoading={running}
                onClick={() => handleRunAll()}
              />
            ) : null}
          </>
        }
      />

      {notice ? (
        <Banner status="success" title={notice} isDismissable onDismiss={() => setNotice(null)} />
      ) : null}
      {error ? <ErrorBanner message={error} onRetry={load} /> : null}

      <Banner
        status="info"
        title="WhatsApp Click-to-Chat & Customer Consent"
        description="WhatsApp buttons open prefilled wa.me links in WhatsApp Web or mobile for staff to review and send manually — never auto-sent without an approved Business API. Customers who opted out do not receive WhatsApp links."
      />

      <Section padding={3}>
        <TabList
          value={tab}
          onChange={(v) => setTab(v as 'notifications' | 'rules' | 'runs' | 'templates')}
          role="tablist"
        >
          <Tab value="notifications" label={`Notifications (${unreadCount} unread)`} />
          <Tab value="rules" label={`Rules (${rules.length})`} />
          <Tab value="templates" label="WhatsApp Templates (EN / Urdu)" />
          <Tab value="runs" label="Execution Logs" />
        </TabList>
      </Section>

      {loading ? (
        <LoadingPanel label="Loading automation workspace..." />
      ) : tab === 'notifications' ? (
        <Section padding={2}>
          <Table
            data={notifications}
            idKey="id"
            density="balanced"
            hasHover
            columns={[
              {
                key: 'severity',
                header: 'Severity',
                renderCell: (n) => <StatusIndicator status={n.severity} />,
              },
              {
                key: 'title',
                header: 'Alert & Details',
                renderCell: (n) => (
                  <VStack gap={0.5}>
                    <Text weight={n.is_read ? 'normal' : 'semibold'} size="sm">
                      {n.title}
                    </Text>
                    <Text type="supporting" size="sm" color="secondary">
                      {n.message}
                    </Text>
                    <Text type="supporting" size="xsm" color="secondary" hasTabularNumbers>
                      {formatKarachiDateTime(n.created_at)} · Email: {n.email_status}
                    </Text>
                  </VStack>
                ),
              },
              {
                key: 'actions',
                header: 'Dispatch & State',
                align: 'end',
                renderCell: (n) => (
                  <HStack gap={1.5} hAlign="end" wrap="wrap">
                    {n.whatsapp_url ? (
                      <Button
                        label="Open in WhatsApp"
                        size="sm"
                        variant="secondary"
                        icon={<MessageCircle size={13} />}
                        href={n.whatsapp_url}
                        target="_blank"
                      />
                    ) : null}
                    {n.is_read === 0 ? (
                      <Button
                        label="Mark Read"
                        size="sm"
                        variant="ghost"
                        onClick={() => handleMarkRead(n.id)}
                      />
                    ) : (
                      <Text type="supporting" size="xsm" color="secondary">
                        Read
                      </Text>
                    )}
                  </HStack>
                ),
              },
            ]}
          />
        </Section>
      ) : tab === 'rules' ? (
        <Section padding={2}>
          <Table
            data={rules}
            idKey="id"
            density="balanced"
            columns={[
              {
                key: 'name',
                header: 'Rule',
                renderCell: (r) => (
                  <VStack gap={0.5}>
                    <Heading level={4}>{r.name}</Heading>
                    <Text type="supporting" size="sm" color="secondary">
                      {r.description}
                    </Text>
                    <Text type="supporting" size="xsm" color="secondary">
                      Config: {r.config_json}
                    </Text>
                  </VStack>
                ),
              },
              {
                key: 'last_run_at',
                header: 'Last Run',
                renderCell: (r) => (
                  <VStack gap={0}>
                    <Text type="supporting" size="sm" hasTabularNumbers>
                      {formatKarachiDateTime(r.last_run_at)}
                    </Text>
                    {r.last_status ? <StatusIndicator status={r.last_status} /> : null}
                  </VStack>
                ),
              },
              {
                key: 'is_enabled',
                header: 'Enabled',
                renderCell: (r) => (
                  <Switch
                    label={r.name}
                    isLabelHidden
                    isDisabled={!isOwner}
                    value={r.is_enabled === 1}
                    onChange={(checked) => handleToggleRule(r, checked)}
                  />
                ),
              },
              {
                key: 'run',
                header: 'Action',
                align: 'end',
                renderCell: (r) =>
                  canRun ? (
                    <Button
                      label="Run Now"
                      size="sm"
                      variant="secondary"
                      onClick={() => handleRunAll(r.rule_key)}
                    />
                  ) : null,
              },
            ]}
          />
        </Section>
      ) : tab === 'templates' ? (
        <Section padding={4}>
          <form onSubmit={handleSaveTemplates}>
            <VStack gap={4}>
              <HStack hAlign="between" vAlign="end" wrap="wrap" gap={3}>
                <VStack width={240}>
                  <Selector
                    label="Active Customer Message Language"
                    isDisabled={!isOwner}
                    value={messageLang}
                    onChange={(v) => setMessageLang((v as WhatsAppLanguage) || 'en')}
                    options={[
                      { value: 'en', label: 'English Templates' },
                      { value: 'ur', label: 'Urdu-Friendly Templates' },
                    ]}
                  />
                </VStack>
                <VStack width={240}>
                  <Selector
                    label="Editing Template Language"
                    value={editLang}
                    onChange={(v) => setEditLang((v as WhatsAppLanguage) || 'en')}
                    options={[
                      { value: 'en', label: 'English Wording' },
                      { value: 'ur', label: 'Urdu-Friendly Wording' },
                    ]}
                  />
                </VStack>
                {isOwner ? (
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    icon={<Save size={14} />}
                    label={savingTpl ? 'Saving...' : 'Save Templates'}
                    isLoading={savingTpl}
                  />
                ) : null}
              </HStack>

              {WHATSAPP_TEMPLATE_META.map((meta) => (
                <VStack key={meta.key} gap={1}>
                  <TextArea
                    label={meta.label}
                    isDisabled={!isOwner}
                    value={templates[editLang]?.[meta.key] ?? ''}
                    onChange={(val) =>
                      setTemplates((prev) => ({
                        ...prev,
                        [editLang]: {
                          ...prev[editLang],
                          [meta.key]: val,
                        },
                      }))
                    }
                    rows={2}
                  />
                  <Text type="supporting" size="xsm" color="secondary">
                    Placeholders: {meta.placeholders}
                  </Text>
                </VStack>
              ))}
            </VStack>
          </form>
        </Section>
      ) : (
        <Section padding={2}>
          <Table
            data={runs}
            idKey="id"
            density="compact"
            columns={[
              {
                key: 'started_at',
                header: 'Timestamp (PKT)',
                renderCell: (r) => (
                  <Text type="supporting" size="xsm" hasTabularNumbers>
                    {formatKarachiDateTime(r.started_at)}
                  </Text>
                ),
              },
              { key: 'rule_key', header: 'Rule Key' },
              { key: 'trigger_source', header: 'Trigger' },
              {
                key: 'status',
                header: 'Status',
                renderCell: (r) => <StatusIndicator status={r.status} />,
              },
              {
                key: 'items_processed',
                header: 'Scanned',
                align: 'end',
                renderCell: (r) => <Text hasTabularNumbers>{r.items_processed}</Text>,
              },
              {
                key: 'notifications_created',
                header: 'Alerts Created',
                align: 'end',
                renderCell: (r) => <Text hasTabularNumbers>{r.notifications_created}</Text>,
              },
              {
                key: 'error_message',
                header: 'Notes',
                renderCell: (r) => <Text type="supporting">{r.error_message || 'OK'}</Text>,
              },
            ]}
          />
        </Section>
      )}
    </VStack>
  );
}
