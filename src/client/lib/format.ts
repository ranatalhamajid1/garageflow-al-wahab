import { WORKSHOP_TIMEZONE } from '../../shared/time.js';

export function formatKarachiDateTime(isoOrSql: string | null | undefined): string {
  if (!isoOrSql) return '—';
  const normalized = isoOrSql.includes('T') ? isoOrSql : `${isoOrSql.replace(' ', 'T')}Z`;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return isoOrSql;
  return new Intl.DateTimeFormat('en-PK', {
    timeZone: WORKSHOP_TIMEZONE,
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(d);
}

export function formatKarachiDate(isoOrDate: string | null | undefined): string {
  if (!isoOrDate) return '—';
  const d = /^\d{4}-\d{2}-\d{2}$/.test(isoOrDate)
    ? new Date(`${isoOrDate}T12:00:00.000+05:00`)
    : new Date(isoOrDate.includes('T') ? isoOrDate : `${isoOrDate.replace(' ', 'T')}Z`);
  if (Number.isNaN(d.getTime())) return isoOrDate;
  return new Intl.DateTimeFormat('en-PK', {
    timeZone: WORKSHOP_TIMEZONE,
    dateStyle: 'medium',
  }).format(d);
}

export function formatRoleLabel(role: string): string {
  switch (role) {
    case 'owner':
      return 'Owner / Admin';
    case 'service_advisor':
      return 'Service Advisor';
    case 'mechanic':
      return 'Mechanic / Technician';
    case 'cashier':
      return 'Cashier';
    default:
      return role;
  }
}

export function formatJobStatusLabel(status: string): string {
  switch (status) {
    case 'booked':
      return 'Booked';
    case 'inspection':
      return 'Inspection';
    case 'awaiting_approval':
      return 'Awaiting Approval';
    case 'in_progress':
      return 'In Progress';
    case 'parts_pending':
      return 'Parts Pending';
    case 'ready_for_collection':
      return 'Ready for Collection';
    case 'delivered':
      return 'Delivered';
    case 'cancelled':
      return 'Cancelled';
    default:
      return status;
  }
}
