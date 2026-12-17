# Al Wahab Workshop — Service Advisor & Mechanic Training Guide

---

## Part A: Service Advisor / Reception (`service_advisor`)

1. **Walk-In Customers (`/` → Walk-In Intake):**
   - Enter customer name, mobile number (`03XX-XXXXXXX`), plate number, make/model, odometer km, complaints, and WhatsApp consent. GarageFlow creates the customer, vehicle, and Job Card in one step.
2. **Search Returning Customers by Phone (`/customers`):**
   - Type the customer's phone digits in the search box to review previous repair history, registered vehicles, and any unpaid balance.
3. **Appointments & Public Bookings (`/appointments`):**
   - Review `Requested` bookings from `/book`, assign a mechanic, and confirm the slot. GarageFlow prevents double-booking a mechanic at the same hour.
   - Click **Convert to Job Card** when the vehicle arrives.
4. **Estimates & Approvals (`/job-cards/:id`):**
   - Add expected labour + spare parts -> click **Generate & Send Estimate Link** -> share via **Copy Link** or **Share via WhatsApp**.

---

## Part B: Mechanic / Technician (`mechanic`)

1. **View Your Assigned Jobs (`/` or `/job-cards` with *My Assigned Jobs* ON):**
   - You automatically see the vehicles assigned to you — no billing clutter.
2. **Record Inspection & Repair Notes (`/job-cards/:id`):**
   - Update odometer reading, write **Inspection Findings**, and log **Repair Notes**.
3. **Issue or Request Spare Parts:**
   - If the required part is in stock, select it under **Spare Parts Used** and issue the exact quantity used (stock deducts automatically).
   - If a part is out of stock, change job status to **Parts Pending** so the advisor/owner arranges stock.
4. **Mark Work Completed:**
   - Once road-tested and clean, update the Job Card status to **Ready for Collection**.
