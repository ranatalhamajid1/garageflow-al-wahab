import { useCallback, useEffect, useState, type ChangeEvent } from 'react';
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
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { Table } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { VStack } from '@astryxdesign/core/VStack';
import { CheckCircle2, Download, FileSpreadsheet, Upload } from 'lucide-react';
import { ApiClientError, api } from '../lib/api.js';
import { useAuth } from '../lib/auth.js';
import { formatKarachiDateTime } from '../lib/format.js';
import { ErrorBanner, LoadingPanel, PageHeader } from '../components/PageHeader.js';
import { StatusIndicator } from '../components/StatusIndicator.js';

type EntityType = 'customers' | 'vehicles' | 'inventory' | 'services';

interface FieldSpec {
  key: string;
  label: string;
  required: boolean;
}

type PreviewRow = {
  rowNumber: number;
  status: 'valid' | 'duplicate' | 'error';
  message: string;
  raw: Record<string, string>;
};

interface PreviewResponse {
  entityType: EntityType;
  fieldSpecs: FieldSpec[];
  headers: string[];
  suggestedMapping: Record<string, string>;
  totalRows: number;
  validCount: number;
  duplicateCount: number;
  errorCount: number;
  previewRows: PreviewRow[];
  errors: Array<{ rowNumber: number; status: string; message: string }>;
}

type ImportHistoryRow = {
  id: number;
  entity_type: string;
  filename: string;
  total_rows: number;
  created_count: number;
  skipped_duplicates: number;
  error_count: number;
  status: string;
  imported_by_name: string | null;
  created_at: string;
};

export function ImportCenterPage() {
  const { can } = useAuth();
  const isOwner = can('owner');

  const [entityType, setEntityType] = useState<EntityType>('customers');
  const [filename, setFilename] = useState('customers-import.csv');
  const [csvText, setCsvText] = useState('');
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [history, setHistory] = useState<ImportHistoryRow[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const loadHistory = useCallback(async () => {
    setLoadingHistory(true);
    try {
      const res = await api.get<{ items: ImportHistoryRow[] }>('/api/imports/history');
      setHistory(res.items);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load import history.');
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  useEffect(() => {
    if (isOwner) {
      void loadHistory();
    } else {
      setLoadingHistory(false);
    }
  }, [isOwner, loadHistory]);

  if (!isOwner) {
    return (
      <VStack gap={4}>
        <PageHeader title="Data Migration & Import Center" />
        <Banner
          status="warning"
          title="Owner Permission Required"
          description="Only the Workshop Owner can import bulk customer, vehicle, inventory, or service spreadsheets."
        />
      </VStack>
    );
  }

  const switchEntity = (next: EntityType) => {
    setEntityType(next);
    setFilename(`${next}-import.csv`);
    setPreview(null);
    setMapping({});
    setError(null);
    setNotice(null);
  };

  const handleFileSelect = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFilename(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      setCsvText(String(reader.result || ''));
      setPreview(null);
      setMapping({});
    };
    reader.readAsText(file);
  };

  const runPreview = async (customMapping?: Record<string, string>) => {
    if (!csvText.trim()) {
      setError('Upload a CSV file or paste CSV rows before previewing.');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.post<PreviewResponse>('/api/imports/preview', {
        entityType,
        csvText,
        columnMapping: customMapping,
      });
      setPreview(res);
      setMapping(res.suggestedMapping);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Preview failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleCommitImport = async () => {
    if (!preview || preview.validCount === 0) {
      setError('No valid new rows are ready to import.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await api.post<{
        createdCount: number;
        skippedDuplicates: number;
        errorCount: number;
      }>('/api/imports/execute', {
        entityType,
        filename,
        csvText,
        columnMapping: mapping,
        confirmed: true,
      });
      setConfirmOpen(false);
      setNotice(
        `Transactional import complete: ${res.createdCount} added, ${res.skippedDuplicates} duplicates skipped, ${res.errorCount} invalid rows skipped.`
      );
      setPreview(null);
      setCsvText('');
      await loadHistory();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Import execution failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <VStack gap={4}>
      <PageHeader
        title="Data Migration & Import Center"
        subtitle="Gradually migrate Al Wahab Workshop records from Excel or notebooks with column mapping, duplicate checks, and rollback-safe SQLite transactions."
        actions={
          <>
            <Button
              label="Download Template CSV"
              size="sm"
              variant="secondary"
              icon={<Download size={14} />}
              href={`/api/imports/templates/${entityType}`}
            />
            <Button
              label="Export Existing CSV"
              size="sm"
              variant="ghost"
              icon={<FileSpreadsheet size={14} />}
              href={`/api/imports/export/${entityType}`}
            />
          </>
        }
      />

      <Banner
        status="info"
        title="Import Order & Financial Safety"
        description="Import Customers first, then Vehicles (matched by customer phone or exact name), Spare Parts, and Services. Existing records and invoices are never overwritten silently."
      />

      {notice ? (
        <Banner status="success" title={notice} isDismissable onDismiss={() => setNotice(null)} />
      ) : null}
      {error ? <ErrorBanner message={error} /> : null}

      <TabList
        value={entityType}
        onChange={(v) => switchEntity(v as EntityType)}
        role="tablist"
        size="md"
      >
        <Tab value="customers" label="Customers" />
        <Tab value="vehicles" label="Vehicles" />
        <Tab value="inventory" label="Spare Parts" />
        <Tab value="services" label="Services" />
      </TabList>

      <Section padding={4}>
        <VStack gap={3}>
          <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
            <VStack gap={0.5}>
              <Heading level={3}>1. Upload or Paste CSV Data ({entityType})</Heading>
              <Text type="supporting" color="secondary">
                Export sheets from Excel as `.csv` (UTF-8) or paste comma-separated lines below.
              </Text>
            </VStack>
            <input type="file" accept=".csv,text/csv" onChange={handleFileSelect} />
          </HStack>

          <TextArea
            label="CSV Content"
            value={csvText}
            onChange={(val) => {
              setCsvText(val);
              setPreview(null);
            }}
            placeholder="Paste CSV headers and rows here..."
            rows={6}
          />

          <HStack gap={2} wrap="wrap">
            <Button
              label={busy ? 'Validating...' : 'Preview & Detect Duplicates'}
              variant="primary"
              icon={<Upload size={15} />}
              isLoading={busy}
              onClick={() => void runPreview()}
            />
            {preview && preview.validCount > 0 ? (
              <Button
                label={`Import ${preview.validCount} Valid Record${preview.validCount === 1 ? '' : 's'}`}
                variant="secondary"
                icon={<CheckCircle2 size={15} />}
                isLoading={busy}
                onClick={() => setConfirmOpen(true)}
              />
            ) : null}
          </HStack>
        </VStack>
      </Section>

      {preview ? (
        <Section padding={4}>
          <VStack gap={4}>
            <Heading level={3}>2. Column Mapping &amp; Validation Preview</Heading>

            <Grid columns={{ minWidth: 160, max: 4 }} gap={3}>
              <Card padding={3}>
                <Text type="supporting" size="xsm" color="secondary">
                  Total Rows
                </Text>
                <Heading level={3}>{preview.totalRows}</Heading>
              </Card>
              <Card padding={3} variant="green">
                <Text type="supporting" size="xsm" color="secondary">
                  Ready to Import
                </Text>
                <Heading level={3}>{preview.validCount}</Heading>
              </Card>
              <Card padding={3} variant="orange">
                <Text type="supporting" size="xsm" color="secondary">
                  Duplicates Skipped
                </Text>
                <Heading level={3}>{preview.duplicateCount}</Heading>
              </Card>
              <Card padding={3} variant={preview.errorCount > 0 ? 'red' : 'default'}>
                <Text type="supporting" size="xsm" color="secondary">
                  Validation Errors
                </Text>
                <Heading level={3}>{preview.errorCount}</Heading>
              </Card>
            </Grid>

            <Grid columns={{ minWidth: 220, max: 3 }} gap={3}>
              {preview.fieldSpecs.map((spec) => (
                <Selector
                  key={spec.key}
                  label={`${spec.label}${spec.required ? ' *' : ''}`}
                  value={mapping[spec.key] ?? ''}
                  onChange={(col) => {
                    const next = { ...mapping, [spec.key]: col ?? '' };
                    setMapping(next);
                  }}
                  options={[
                    { value: '', label: '— Not Mapped —' },
                    ...preview.headers.map((h) => ({ value: h, label: h })),
                  ]}
                />
              ))}
            </Grid>

            <HStack gap={2}>
              <Button
                label="Re-Validate with Updated Mapping"
                size="sm"
                variant="secondary"
                isLoading={busy}
                onClick={() => void runPreview(mapping)}
              />
            </HStack>

            <Divider />

            <Table
              data={preview.previewRows}
              idKey="rowNumber"
              density="compact"
              columns={[
                {
                  key: 'rowNumber',
                  header: 'Row',
                  renderCell: (r) => <Text hasTabularNumbers>#{r.rowNumber}</Text>,
                },
                {
                  key: 'status',
                  header: 'Check',
                  renderCell: (r) => (
                    <StatusIndicator
                      status={
                        r.status === 'valid'
                          ? 'completed'
                          : r.status === 'duplicate'
                            ? 'pending'
                            : 'overdue'
                      }
                    />
                  ),
                },
                {
                  key: 'summary',
                  header: 'Mapped Values',
                  renderCell: (r) => (
                    <Text size="sm">
                      {Object.values(r.raw)
                        .filter(Boolean)
                        .slice(0, 4)
                        .join(' · ') || '—'}
                    </Text>
                  ),
                },
                {
                  key: 'message',
                  header: 'Details',
                  renderCell: (r) => (
                    <Text type="supporting" size="sm" color="secondary">
                      {r.message}
                    </Text>
                  ),
                },
              ]}
            />
          </VStack>
        </Section>
      ) : null}

      <Section padding={4}>
        <VStack gap={3}>
          <Heading level={3}>Import History</Heading>
          {loadingHistory ? (
            <LoadingPanel label="Loading import logs..." />
          ) : history.length === 0 ? (
            <Text type="supporting" color="secondary">
              No CSV imports executed yet.
            </Text>
          ) : (
            <Table
              data={history}
              idKey="id"
              density="compact"
              columns={[
                {
                  key: 'created_at',
                  header: 'Time (PKT)',
                  renderCell: (h) => (
                    <Text type="supporting" size="xsm" hasTabularNumbers>
                      {formatKarachiDateTime(h.created_at)}
                    </Text>
                  ),
                },
                { key: 'entity_type', header: 'Entity' },
                { key: 'filename', header: 'File' },
                {
                  key: 'created_count',
                  header: 'Added',
                  align: 'end',
                  renderCell: (h) => <Text hasTabularNumbers>{h.created_count}</Text>,
                },
                {
                  key: 'skipped_duplicates',
                  header: 'Duplicates',
                  align: 'end',
                  renderCell: (h) => <Text hasTabularNumbers>{h.skipped_duplicates}</Text>,
                },
                {
                  key: 'error_count',
                  header: 'Errors',
                  align: 'end',
                  renderCell: (h) => <Text hasTabularNumbers>{h.error_count}</Text>,
                },
                {
                  key: 'imported_by_name',
                  header: 'Operator',
                  renderCell: (h) => <Text>{h.imported_by_name || '—'}</Text>,
                },
              ]}
            />
          )}
        </VStack>
      </Section>

      <Dialog isOpen={confirmOpen} onOpenChange={setConfirmOpen} width={480} purpose="required">
        <VStack gap={3} padding={4}>
          <Heading level={2}>Confirm Data Import</Heading>
          <Text type="body" color="secondary">
            Importing <strong>{filename}</strong> into <strong>{entityType}</strong> inside an atomic SQLite transaction. Existing financial records and customer rows are never silently overwritten.
          </Text>
          {preview ? (
            <Grid columns={{ minWidth: 120, max: 3 }} gap={2}>
              <Card padding={2} variant="green">
                <Text type="supporting" size="xsm" color="secondary">
                  Will Add
                </Text>
                <Heading level={4}>{preview.validCount}</Heading>
              </Card>
              <Card padding={2} variant="orange">
                <Text type="supporting" size="xsm" color="secondary">
                  Duplicates Skipped
                </Text>
                <Heading level={4}>{preview.duplicateCount}</Heading>
              </Card>
              <Card padding={2}>
                <Text type="supporting" size="xsm" color="secondary">
                  Invalid Skipped
                </Text>
                <Heading level={4}>{preview.errorCount}</Heading>
              </Card>
            </Grid>
          ) : null}
          <HStack hAlign="end" gap={2}>
            <Button label="Cancel" variant="secondary" onClick={() => setConfirmOpen(false)} />
            <Button
              label={busy ? 'Importing...' : 'Confirm & Commit Import'}
              variant="primary"
              isLoading={busy}
              onClick={() => void handleCommitImport()}
            />
          </HStack>
        </VStack>
      </Dialog>
    </VStack>
  );
}
