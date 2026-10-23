-- Role của ứng dụng: không phải superuser, không BYPASSRLS (ADR-003).
CREATE ROLE kitbase_app LOGIN PASSWORD 'dev' NOSUPERUSER NOBYPASSRLS;
GRANT CONNECT ON DATABASE kitbase TO kitbase_app;
GRANT USAGE ON SCHEMA public TO kitbase_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO kitbase_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO kitbase_app;
ALTER ROLE kitbase_app SET idle_in_transaction_session_timeout = '10s';
