CREATE ROLE rent_maintenance_app LOGIN PASSWORD 'CHANGE_ME_TO_A_STRONG_PASSWORD';

GRANT CONNECT ON DATABASE neondb TO rent_maintenance_app;

GRANT USAGE ON SCHEMA access, tenancy TO rent_maintenance_app;
GRANT SELECT ON access.properties, access.property_managers, access.units TO rent_maintenance_app;
GRANT SELECT (id, name, email, role, status, landlord_id) ON access.users TO rent_maintenance_app;
GRANT SELECT ON tenancy.tenants, tenancy.leases TO rent_maintenance_app;

GRANT USAGE ON SCHEMA rent_maintenance TO rent_maintenance_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA rent_maintenance TO rent_maintenance_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA rent_maintenance GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO rent_maintenance_app;
