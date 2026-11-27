REVOKE SELECT ON ALL TABLES IN SCHEMA access, tenancy FROM rent_maintenance_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA access REVOKE SELECT ON TABLES FROM rent_maintenance_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA tenancy REVOKE SELECT ON TABLES FROM rent_maintenance_app;

GRANT SELECT ON access.properties, access.property_managers, access.units TO rent_maintenance_app;
GRANT SELECT (id, name, email, role, status, landlord_id) ON access.users TO rent_maintenance_app;
GRANT SELECT ON tenancy.tenants, tenancy.leases TO rent_maintenance_app;
