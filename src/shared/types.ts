export type UserRole = 'owner' | 'service_advisor' | 'mechanic' | 'cashier';

export type VehicleType = 'car' | 'motorcycle' | 'other';

export type AppointmentStatus =
  | 'requested'
  | 'confirmed'
  | 'arrived'
  | 'converted'
  | 'completed'
  | 'cancelled'
  | 'no_show';

export type JobCardStatus =
  | 'booked'
  | 'inspection'
  | 'awaiting_approval'
  | 'in_progress'
  | 'parts_pending'
  | 'ready_for_collection'
  | 'delivered'
  | 'cancelled';

export const JOB_CARD_STATUS_FLOW: readonly JobCardStatus[] = [
  'booked',
  'inspection',
  'awaiting_approval',
  'in_progress',
  'parts_pending',
  'ready_for_collection',
  'delivered',
] as const;

export type EstimateStatus = 'draft' | 'sent' | 'approved' | 'rejected' | 'superseded';

export type InvoiceStatus = 'unpaid' | 'partial' | 'paid' | 'overdue' | 'void';

export type StockMovementType =
  | 'purchase'
  | 'job_consumption'
  | 'job_return'
  | 'adjustment'
  | 'initial';

export type AutomationRuleKey =
  | 'appointment_reminder'
  | 'approval_followup'
  | 'low_stock_detection'
  | 'vehicle_collection_reminder'
  | 'outstanding_invoice'
  | 'service_retention'
  | 'daily_business_summary';

export interface AuthUser {
  id: number;
  workshopId: number;
  name: string;
  email: string;
  phone: string | null;
  role: UserRole;
  isActive: boolean;
}
