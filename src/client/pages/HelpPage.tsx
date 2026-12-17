import { useState } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Divider } from '@astryxdesign/core/Divider';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import { ArrowRight, RotateCw } from 'lucide-react';
import { FlipGuideCard } from '../components/MotionPrimitives.js';
import { PageHeader } from '../components/PageHeader.js';

interface OperatorGuide {
  id: string;
  title: string;
  role: 'owner' | 'service_advisor' | 'mechanic' | 'cashier';
  roleLabel: string;
  summary: string;
  href: string;
  actionLabel: string;
  steps: string[];
}

const OPERATOR_GUIDES: OperatorGuide[] = [
  {
    id: 'appointment',
    title: 'How to Create an Appointment',
    role: 'service_advisor',
    roleLabel: 'Owner / Service Advisor',
    summary: 'Schedule car or motorcycle service bays with automatic mechanic conflict checks.',
    href: '/appointments',
    actionLabel: 'Open Appointments',
    steps: [
      'Open Appointments and click New Appointment (or Walk-In).',
      'Select an existing customer and vehicle, or enter walk-in contact details.',
      'Choose Service Type, start date/time, and assign an available mechanic.',
      'Save — GarageFlow automatically blocks overlapping time slots for that mechanic.',
    ],
  },
  {
    id: 'vehicle',
    title: 'How to Register a Vehicle',
    role: 'service_advisor',
    roleLabel: 'Owner / Service Advisor',
    summary: 'Link cars and motorcycles cleanly under a customer record with plate uniqueness.',
    href: '/vehicles',
    actionLabel: 'Open Vehicles',
    steps: [
      'Go to Vehicles (or open a Customer detail page) and click Add Vehicle.',
      'Select Vehicle Type (Car or Motorcycle), Registration Number, Make, Model, and Year.',
      'Enter Engine Details and current Odometer reading in km.',
      'Save to track complete service history on every future visit.',
    ],
  },
  {
    id: 'job-card',
    title: 'How to Create a Job Card',
    role: 'service_advisor',
    roleLabel: 'Owner / Service Advisor',
    summary: 'Convert a confirmed booking or walk-in into a tracked workshop bay job card.',
    href: '/job-cards',
    actionLabel: 'Open Job Cards',
    steps: [
      'From Appointments, click Convert to Job Card, OR go to Job Cards and click New Job Card.',
      'Confirm customer, vehicle, odometer reading, and repair category.',
      'Record reported customer complaints and initial inspection findings.',
      'Track status step-by-step from Booked through Delivered.',
    ],
  },
  {
    id: 'mechanic',
    title: 'How to Assign a Mechanic',
    role: 'service_advisor',
    roleLabel: 'Owner / Service Advisor',
    summary: 'Assign workshop technicians so each bay has clear ownership and printable instructions.',
    href: '/job-cards',
    actionLabel: 'View Active Jobs',
    steps: [
      'Open the target Job Card detail page.',
      'Select the mechanic from the Assigned Mechanic dropdown and click Save Assignment.',
      'GarageFlow logs the assignment in the job timeline with timestamp and actor name.',
      'Use Print Job Card to hand a hard copy to the bay technician if needed.',
    ],
  },
  {
    id: 'estimate',
    title: 'How to Approve Repair Estimates',
    role: 'service_advisor',
    roleLabel: 'Service Advisor / Customer',
    summary: 'Share a unique token link so the vehicle owner approves or declines work without signing in.',
    href: '/job-cards',
    actionLabel: 'Open Job Cards',
    steps: [
      'Add proposed Labour Operations and Spare Parts inside the Job Card.',
      'Click Generate & Send Estimate (apply any discount or tax rate adjustment).',
      'Copy the Customer Approval Link or click the WhatsApp share action.',
      'Once the customer approves online, the job moves automatically to In Progress.',
    ],
  },
  {
    id: 'parts',
    title: 'How to Record Spare Parts',
    role: 'mechanic',
    roleLabel: 'Mechanic / Advisor',
    summary: 'Issue parts from inventory onto a job card inside a single safe database transaction.',
    href: '/inventory',
    actionLabel: 'Open Inventory',
    steps: [
      'Open the Job Card and go to the Spare Parts Used section.',
      'Pick the part SKU and enter quantity issued from workshop stock.',
      'GarageFlow deducts stock atomically and prevents accidental negative stock.',
      'If stock reaches the reorder level, a Low Stock alert is generated automatically.',
    ],
  },
  {
    id: 'invoice',
    title: 'How to Generate Invoices',
    role: 'cashier',
    roleLabel: 'Owner / Advisor / Cashier',
    summary: 'Lock completed labour, parts, discounts, and PKR tax onto an official workshop invoice.',
    href: '/invoices',
    actionLabel: 'Open Invoices',
    steps: [
      'When work is ready, open the Job Card and click Generate Invoice.',
      'Verify subtotal, discount, tax rate, and due date (defaults to workshop settings).',
      'Click Generate Invoice to assign a unique INV sequence number.',
      'Open Print Receipt for an A4/counter printable invoice copy.',
    ],
  },
  {
    id: 'payments',
    title: 'How to Receive Payments',
    role: 'cashier',
    roleLabel: 'Owner / Advisor / Cashier',
    summary: 'Record full or partial PKR payments across cash, IBFT bank transfer, or mobile wallets.',
    href: '/invoices',
    actionLabel: 'Open Invoices',
    steps: [
      'Open any Unpaid, Partial, or Overdue invoice from Invoices.',
      'Click Record Payment and enter the exact PKR amount received.',
      'Choose the payment method (Cash, IBFT, JazzCash/Easypaisa, Card) and optional reference ID.',
      'GarageFlow generates a RCP receipt number and updates remaining customer balance.',
    ],
  },
  {
    id: 'whatsapp',
    title: 'How to Use WhatsApp Reminders',
    role: 'service_advisor',
    roleLabel: 'All Workshop Staff',
    summary: 'Open pre-filled WhatsApp click-to-chat messages directly from automated reminders.',
    href: '/automations',
    actionLabel: 'Open Automations',
    steps: [
      'Open Automations to review unread appointment, approval, collection, or overdue alerts.',
      'Click Open WhatsApp on any alert with a valid Pakistani mobile number (+92).',
      'Review the pre-filled message in WhatsApp Web or Desktop and press Send yourself.',
      'Mark notifications as Read once followed up so your team stays in sync.',
    ],
  },
  {
    id: 'reports',
    title: 'How to Generate Reports & Backups',
    role: 'owner',
    roleLabel: 'Owner / Advisor / Cashier',
    summary: 'Export CSV revenue/inventory spreadsheets safely and manage SQLite database backups.',
    href: '/reports',
    actionLabel: 'Open Reports',
    steps: [
      'Go to Reports and choose your From and To dates (Asia/Karachi calendar).',
      'Review Daily, Weekly, Monthly revenue, parts COGS, and estimated gross profit.',
      'Click Export CSV (Revenue, Invoices, Inventory, or Job Cards) to download.',
      'Owners can create, validate, download, and restore database backups in Settings.',
    ],
  },
];

export function HelpPage() {
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');

  const q = search.trim().toLowerCase();
  const filtered = OPERATOR_GUIDES.filter((g) => {
    if (roleFilter !== 'all' && g.role !== roleFilter) return false;
    if (!q) return true;
    return (
      g.title.toLowerCase().includes(q) ||
      g.summary.toLowerCase().includes(q) ||
      g.steps.some((s) => s.toLowerCase().includes(q))
    );
  });

  return (
    <VStack gap={4}>
      <PageHeader
        title="Workshop Operator Guide"
        subtitle="Practical step-by-step checklists for Service Advisors, Mechanics, Cashiers, and Owners. Flip any card to view steps."
      />

      <Banner
        status="info"
        title="WhatsApp & Backup Honesty Note"
        description="WhatsApp links open a pre-filled click-to-chat message (wa.me) for staff to confirm and send manually — GarageFlow never pretends messages auto-sent. Owners should verify regular backups in Settings."
      />

      <HStack gap={3} wrap="wrap" vAlign="end">
        <VStack width={280}>
          <TextInput
            label="Search operator tasks"
            type="search"
            value={search}
            onChange={setSearch}
            placeholder="e.g. invoice, backup, stock, estimate..."
          />
        </VStack>
        <VStack width={220}>
          <Selector
            label="Filter by Role"
            value={roleFilter}
            onChange={(val) => setRoleFilter(val || 'all')}
            options={[
              { value: 'all', label: 'All Staff Roles' },
              { value: 'service_advisor', label: 'Service Advisor' },
              { value: 'mechanic', label: 'Mechanic / Technician' },
              { value: 'cashier', label: 'Cashier' },
              { value: 'owner', label: 'Owner / Admin' },
            ]}
          />
        </VStack>
      </HStack>

      {filtered.length === 0 ? (
        <Banner
          status="info"
          title="No matching guides found"
          description="Try clearing your search or switching the role filter to All Staff Roles."
        />
      ) : (
        <Grid columns={{ minWidth: 300, max: 2 }} gap={4}>
          {filtered.map((guide) => (
            <FlipGuideCard
              key={guide.id}
              front={(onFlip) => (
                <VStack gap={3}>
                  <VStack gap={1}>
                    <Text type="supporting" size="xsm" color="secondary" weight="semibold">
                      {guide.roleLabel}
                    </Text>
                    <Heading level={3}>{guide.title}</Heading>
                    <Text type="body" size="sm" color="secondary">
                      {guide.summary}
                    </Text>
                  </VStack>
                  <Divider />
                  <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
                    <Button
                      label="Flip for Steps"
                      size="sm"
                      variant="primary"
                      icon={<RotateCw size={14} />}
                      onClick={onFlip}
                    />
                    <Button
                      label={guide.actionLabel}
                      size="sm"
                      variant="ghost"
                      icon={<ArrowRight size={14} />}
                      href={guide.href}
                    />
                  </HStack>
                </VStack>
              )}
              back={(onFlip) => (
                <VStack gap={2}>
                  <HStack hAlign="between" vAlign="center">
                    <Heading level={4}>{guide.title}</Heading>
                    <Button
                      label="Front"
                      size="sm"
                      variant="secondary"
                      icon={<RotateCw size={14} />}
                      onClick={onFlip}
                    />
                  </HStack>
                  <VStack gap={1}>
                    {guide.steps.map((step, idx) => (
                      <Text key={idx} size="sm">
                        {idx + 1}. {step}
                      </Text>
                    ))}
                  </VStack>
                  <HStack hAlign="end">
                    <Button
                      label={guide.actionLabel}
                      size="sm"
                      variant="primary"
                      icon={<ArrowRight size={14} />}
                      href={guide.href}
                    />
                  </HStack>
                </VStack>
              )}
            />
          ))}
        </Grid>
      )}
    </VStack>
  );
}
