# Al Wahab Workshop — Service Advisor Training Guide

**Role Permissions (`service_advisor`):** Full access to customer reception, vehicle registration, walk-in intake, appointments, job cards, estimates, spare parts issuing, and generating customer invoices. Restricted from workshop owner settings, SQLite backup/restore, bulk CSV data imports, and team/password management.

---

## Core Service Advisor Responsibilities

1. **Phone Search & Walk-In Registration (`/` or `/customers`):**
   - Search existing customers by mobile number (`03XX-XXXXXXX`) before creating a duplicate entry.
   - For walk-in arrivals, click **Walk-In Intake** on Overview to register the customer, vehicle registration number, odometer reading, complaint, assigned mechanic, and open job card in one atomic step.
   - Confirm whether the customer consents to WhatsApp service/reminder links (`WhatsApp Opt-In`).

2. **Scheduling & Conflict Prevention (`/appointments`):**
   - Book upcoming visits across agenda, weekly, and monthly views.
   - Confirm public booking requests arriving via `/book` and convert arrivals cleanly with **Convert to Job Card**.
   - GarageFlow prevents double-booking the same mechanic into overlapping time slots.

3. **Job Cards, Estimates & Customer Approvals (`/job-cards/:id`):**
   - Record clear customer complaints and mechanic inspection notes.
   - Add proposed labour charges and spare parts, review discount and workshop tax rate, and click **Generate & Send Estimate**.
   - Share the generated customer approval URL (or click **Open in WhatsApp** to send personally after reviewing the wording). Never send an unreviewed message.

4. **Tracking Job Stages & Delivery:**
   - Monitor pipeline progress: `Booked → Inspection → Awaiting Approval → In Progress → Parts Pending → Ready for Collection → Delivered`.
   - When marked `Ready for Collection`, notify the customer via the manual click-to-chat WhatsApp reminder or call, and hand off to the Cashier for invoicing and payment collection.

5. **Submitting Pilot Feedback:**
   - Click **Pilot Feedback** in the sidebar footer whenever a service name, screen wording, or repair workflow feels slow or unclear.
