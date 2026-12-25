CREATE OR REPLACE FUNCTION setu_block_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'SETU_IMMUTABLE: % on % is not allowed', TG_OP, TG_TABLE_NAME
    USING ERRCODE = 'P0001';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER platform_audit_append_only BEFORE UPDATE OR DELETE ON "PlatformAuditLog"
  FOR EACH ROW EXECUTE FUNCTION setu_block_mutation();
CREATE TRIGGER support_access_log_append_only BEFORE UPDATE OR DELETE ON "SupportAccessLog"
  FOR EACH ROW EXECUTE FUNCTION setu_block_mutation();

ALTER TABLE "Client" ADD CONSTRAINT client_slug CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,40}$');
ALTER TABLE "Client" ADD CONSTRAINT client_notice CHECK ("noticeDays" BETWEEN 0 AND 90);
CREATE UNIQUE INDEX client_domain_single_primary ON "ClientDomain" ("clientId") WHERE "isPrimary";
