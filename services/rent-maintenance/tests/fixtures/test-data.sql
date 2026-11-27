INSERT INTO access.users (id, name, email, password_hash, role) VALUES
  ('a0000000-0000-4000-8000-000000000001', 'Karim Nabil',  'landlord@example.com', '$2b$10$vTVKAPaL/dnoU0Kd45/2vu9Iy6t2jEvtx2k1ScTE10XaIJL5mSqAu', 'landlord'),
  ('a0000000-0000-4000-8000-000000000002', 'Hana Youssef', 'manager@example.com',  '$2b$10$vTVKAPaL/dnoU0Kd45/2vu9Iy6t2jEvtx2k1ScTE10XaIJL5mSqAu', 'manager'),
  ('a0000000-0000-4000-8000-000000000003', 'Ali Hassan',   'ali@example.com',      '$2b$10$vTVKAPaL/dnoU0Kd45/2vu9Iy6t2jEvtx2k1ScTE10XaIJL5mSqAu', 'tenant'),
  ('a0000000-0000-4000-8000-000000000004', 'Bob Samir',    'bob@example.com',      '$2b$10$vTVKAPaL/dnoU0Kd45/2vu9Iy6t2jEvtx2k1ScTE10XaIJL5mSqAu', 'tenant'),
  ('a0000000-0000-4000-8000-000000000005', 'Nour Adel',    'nour@example.com',     '$2b$10$vTVKAPaL/dnoU0Kd45/2vu9Iy6t2jEvtx2k1ScTE10XaIJL5mSqAu', 'tenant')
ON CONFLICT DO NOTHING;

INSERT INTO access.properties (id, landlord_id, name, address, type) VALUES
  ('b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'Palm Tower', '12 Corniche Street, Alexandria', 'Apartment building'),
  ('b0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000001', 'Nile View',  '45 Nile Street, Cairo',          'Apartment building')
ON CONFLICT DO NOTHING;

INSERT INTO access.property_managers (property_id, user_id) VALUES
  ('b0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000002')
ON CONFLICT DO NOTHING;

INSERT INTO access.units (id, property_id, unit_number, floor, rooms, monthly_rent, status) VALUES
  ('c0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', '101', 1, 2, 5000, 'Occupied'),
  ('c0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001', '102', 1, 2, 4500, 'Occupied'),
  ('c0000000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-000000000001', '103', 1, 1, 4000, 'Vacant'),
  ('c0000000-0000-4000-8000-000000000004', 'b0000000-0000-4000-8000-000000000002', '204', 2, 3, 5000, 'Occupied'),
  ('c0000000-0000-4000-8000-000000000005', 'b0000000-0000-4000-8000-000000000002', '205', 2, 3, 6000, 'Vacant')
ON CONFLICT DO NOTHING;

INSERT INTO tenancy.tenants (id, user_id, full_name, phone, email, emergency_name, emergency_phone, created_by) VALUES
  ('d0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000003', 'Ali Hassan', '0100111', 'ali@example.com',  'Mona Hassan', '0100999', 'a0000000-0000-4000-8000-000000000001'),
  ('d0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000004', 'Bob Samir',  '0100222', 'bob@example.com',  'Sara Samir',  '0100888', 'a0000000-0000-4000-8000-000000000001'),
  ('d0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000005', 'Nour Adel',  '0100333', 'nour@example.com', 'Adel Fouad',  '0100777', 'a0000000-0000-4000-8000-000000000001'),
  ('d0000000-0000-4000-8000-000000000004', NULL,                                   'Omar Fathy', '0100444', 'omar@example.com', 'Hoda Fathy',  '0100666', 'a0000000-0000-4000-8000-000000000001')
ON CONFLICT DO NOTHING;

INSERT INTO tenancy.leases (id, unit_id, property_id, tenant_id, start_date, end_date, monthly_rent, due_day, deposit, status)
SELECT v.id::uuid, v.unit_id::uuid, (SELECT property_id FROM access.units WHERE id = v.unit_id::uuid), v.tenant_id::uuid,
       v.start_date::timestamptz, v.end_date::timestamptz, v.rent, v.due_day, v.rent, 'Active'
FROM (
  SELECT (now() AT TIME ZONE 'Africa/Cairo')::date AS t,
         date_trunc('month', now() AT TIME ZONE 'Africa/Cairo')::date AS m
) d,
LATERAL (VALUES
  ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001',
   (d.m - interval '10 months')::date + 19, d.t + 20,  5000, 5),
  ('e0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000003',
   (d.m - interval '6 months')::date,       d.t + 200, 4500, 1),
  ('e0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000004', 'd0000000-0000-4000-8000-000000000002',
   (d.m - interval '3 months')::date,       d.t + 300, 5000, 10)
) AS v (id, unit_id, tenant_id, start_date, end_date, rent, due_day)
ON CONFLICT DO NOTHING;

INSERT INTO rent_maintenance.rent_charges (lease_id, period, due_date, amount_due, amount_paid)
SELECT l.id, p.period, p.period + (l.due_day - 1), l.monthly_rent, v.paid
FROM (VALUES
  ('e0000000-0000-4000-8000-000000000001'::uuid, 1, 5000),
  ('e0000000-0000-4000-8000-000000000002'::uuid, 1, 2000),
  ('e0000000-0000-4000-8000-000000000003'::uuid, 1, 0),
  ('e0000000-0000-4000-8000-000000000001'::uuid, 0, 0),
  ('e0000000-0000-4000-8000-000000000002'::uuid, 0, 0),
  ('e0000000-0000-4000-8000-000000000003'::uuid, 0, 5000)
) AS v (lease_id, months_ago, paid)
JOIN tenancy.leases l ON l.id = v.lease_id
CROSS JOIN LATERAL (
  SELECT (date_trunc('month', now() AT TIME ZONE 'Africa/Cairo') - make_interval(months => v.months_ago))::date AS period
) p
WHERE NOT EXISTS (SELECT 1 FROM rent_maintenance.rent_charges existing WHERE existing.lease_id = l.id)
ON CONFLICT (lease_id, period) DO NOTHING;

INSERT INTO rent_maintenance.payments (id, rent_charge_id, amount, paid_on, method, reference, recorded_by)
SELECT v.id::uuid, c.id, v.amount, LEAST(c.due_date, (now() AT TIME ZONE 'Africa/Cairo')::date), v.method, v.reference,
       'a0000000-0000-4000-8000-000000000001'
FROM (VALUES
  ('90000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000001'::uuid, 1, 5000, 'Transfer', 'TRX-1001'),
  ('90000000-0000-4000-8000-000000000002', 'e0000000-0000-4000-8000-000000000002'::uuid, 1, 2000, 'Cash',     NULL),
  ('90000000-0000-4000-8000-000000000003', 'e0000000-0000-4000-8000-000000000003'::uuid, 0, 5000, 'Cheque',   'CHQ-552')
) AS v (id, lease_id, months_ago, amount, method, reference)
JOIN rent_maintenance.rent_charges c ON c.lease_id = v.lease_id
 AND c.period = (date_trunc('month', now() AT TIME ZONE 'Africa/Cairo') - make_interval(months => v.months_ago))::date
ON CONFLICT DO NOTHING;

UPDATE rent_maintenance.rent_charges SET status = CASE
    WHEN amount_paid >= amount_due THEN 'Paid'
    WHEN due_date < (now() AT TIME ZONE 'Africa/Cairo')::date THEN 'Overdue'
    WHEN amount_paid > 0 THEN 'Partially Paid'
    ELSE 'Pending' END
WHERE lease_id IN ('e0000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000002', 'e0000000-0000-4000-8000-000000000003');

INSERT INTO rent_maintenance.maintenance_requests
  (id, unit_id, tenant_id, requested_by, category, description, priority, status,
   contractor_name, contractor_phone, cost, created_at, updated_at, resolved_at, closed_at)
VALUES
  ('f0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001',
   'a0000000-0000-4000-8000-000000000003', 'Plumbing', 'Kitchen sink is leaking under the cabinet.', 'High', 'Open',
   NULL, NULL, NULL, now() - interval '2 days', now() - interval '2 days', NULL, NULL),
  ('f0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000004', 'd0000000-0000-4000-8000-000000000002',
   'a0000000-0000-4000-8000-000000000004', 'Electrical', 'Living room sockets stopped working.', 'Medium', 'In Progress',
   'Sparks Co.', '0100555123', NULL, now() - interval '10 days', now() - interval '8 days', NULL, NULL),
  ('f0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000003',
   'a0000000-0000-4000-8000-000000000005', 'Appliance', 'Air conditioner makes a loud noise at night.', 'Low', 'Resolved',
   'CoolAir Services', '0100555456', 750, now() - interval '25 days', now() - interval '20 days', now() - interval '20 days', NULL),
  ('f0000000-0000-4000-8000-000000000004', 'c0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001',
   'a0000000-0000-4000-8000-000000000003', 'Pest', 'Ants coming in near the kitchen window.', 'Medium', 'Closed',
   'PestAway', '0100555789', 300, now() - interval '40 days', now() - interval '36 days', now() - interval '37 days', now() - interval '36 days')
ON CONFLICT DO NOTHING;

INSERT INTO rent_maintenance.maintenance_status_history (id, request_id, from_status, to_status, note, changed_by, changed_at) VALUES
  ('70000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001', NULL, 'Open', NULL, 'a0000000-0000-4000-8000-000000000003', now() - interval '2 days'),
  ('70000000-0000-4000-8000-000000000002', 'f0000000-0000-4000-8000-000000000002', NULL, 'Open', NULL, 'a0000000-0000-4000-8000-000000000004', now() - interval '10 days'),
  ('70000000-0000-4000-8000-000000000003', 'f0000000-0000-4000-8000-000000000002', 'Open', 'In Progress', 'Electrician booked', 'a0000000-0000-4000-8000-000000000001', now() - interval '8 days'),
  ('70000000-0000-4000-8000-000000000004', 'f0000000-0000-4000-8000-000000000003', NULL, 'Open', NULL, 'a0000000-0000-4000-8000-000000000005', now() - interval '25 days'),
  ('70000000-0000-4000-8000-000000000005', 'f0000000-0000-4000-8000-000000000003', 'Open', 'In Progress', NULL, 'a0000000-0000-4000-8000-000000000001', now() - interval '23 days'),
  ('70000000-0000-4000-8000-000000000006', 'f0000000-0000-4000-8000-000000000003', 'In Progress', 'Resolved', 'Fan motor replaced', 'a0000000-0000-4000-8000-000000000001', now() - interval '20 days'),
  ('70000000-0000-4000-8000-000000000007', 'f0000000-0000-4000-8000-000000000004', NULL, 'Open', NULL, 'a0000000-0000-4000-8000-000000000003', now() - interval '40 days'),
  ('70000000-0000-4000-8000-000000000008', 'f0000000-0000-4000-8000-000000000004', 'Open', 'In Progress', NULL, 'a0000000-0000-4000-8000-000000000001', now() - interval '39 days'),
  ('70000000-0000-4000-8000-000000000009', 'f0000000-0000-4000-8000-000000000004', 'In Progress', 'Resolved', NULL, 'a0000000-0000-4000-8000-000000000001', now() - interval '37 days'),
  ('70000000-0000-4000-8000-000000000010', 'f0000000-0000-4000-8000-000000000004', 'Resolved', 'Closed', NULL, 'a0000000-0000-4000-8000-000000000001', now() - interval '36 days')
ON CONFLICT DO NOTHING;
