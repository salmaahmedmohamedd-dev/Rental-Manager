const ids = {
  landlord: 'a0000000-0000-4000-8000-000000000001',
  manager: 'a0000000-0000-4000-8000-000000000002',
  aliUser: 'a0000000-0000-4000-8000-000000000003',
  bobUser: 'a0000000-0000-4000-8000-000000000004',
  nourUser: 'a0000000-0000-4000-8000-000000000005',
  palm: 'b0000000-0000-4000-8000-000000000001',
  nile: 'b0000000-0000-4000-8000-000000000002',
  unit101: 'c0000000-0000-4000-8000-000000000001',
  unit102: 'c0000000-0000-4000-8000-000000000002',
  unit103: 'c0000000-0000-4000-8000-000000000003',
  unit204: 'c0000000-0000-4000-8000-000000000004',
  unit205: 'c0000000-0000-4000-8000-000000000005',
  ali: 'd0000000-0000-4000-8000-000000000001',
  bob: 'd0000000-0000-4000-8000-000000000002',
  nour: 'd0000000-0000-4000-8000-000000000003',
  omar: 'd0000000-0000-4000-8000-000000000004',
  lease1: 'e0000000-0000-4000-8000-000000000001',
  lease2: 'e0000000-0000-4000-8000-000000000002',
  lease3: 'e0000000-0000-4000-8000-000000000003',
  req1: 'f0000000-0000-4000-8000-000000000001',
  req2: 'f0000000-0000-4000-8000-000000000002',
  req3: 'f0000000-0000-4000-8000-000000000003',
  req4: 'f0000000-0000-4000-8000-000000000004'
};

module.exports = { ids, password: 'Rental#2026' };

const users = {
  landlord: { id: ids.landlord, role: 'landlord', name: 'Karim Nabil', email: 'landlord@example.com' },
  manager: { id: ids.manager, role: 'manager', name: 'Hana Youssef', email: 'manager@example.com' },
  ali: { id: ids.aliUser, role: 'tenant', name: 'Ali Hassan', email: 'ali@example.com' },
  bob: { id: ids.bobUser, role: 'tenant', name: 'Bob Samir', email: 'bob@example.com' },
  nour: { id: ids.nourUser, role: 'tenant', name: 'Nour Adel', email: 'nour@example.com' }
};

module.exports.users = users;
