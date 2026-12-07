-- =============================================================================
-- 077_doctor_council.sql
-- CRMLAB-211 (D-344): conselho do numero do medico (CRM, CRN, CRO, CRBM, OUTRO).
-- SCHEMA.md §55. So DDL (o UPDATE so preenche a coluna nova antes do CHECK).
-- Idempotente.
--
-- `crm`/`crm_uf` mantem o nome e passam a ser o numero e a UF do conselho.
-- Unicidade passa a ser (tenant, conselho, numero, UF).
-- =============================================================================

ALTER TABLE doctors ADD COLUMN IF NOT EXISTS council VARCHAR(10);

-- Todo numero cadastrado ate aqui era CRM.
UPDATE doctors SET council = 'CRM' WHERE crm IS NOT NULL AND council IS NULL;

ALTER TABLE doctors DROP CONSTRAINT IF EXISTS doctors_council_check;
ALTER TABLE doctors ADD CONSTRAINT doctors_council_check
  CHECK (council IS NULL OR council IN ('CRM', 'CRN', 'CRO', 'CRBM', 'OUTRO'));

-- Conselho se e so se ha numero.
ALTER TABLE doctors DROP CONSTRAINT IF EXISTS doctors_council_with_number_check;
ALTER TABLE doctors ADD CONSTRAINT doctors_council_with_number_check
  CHECK ((crm IS NULL) = (council IS NULL));

DROP INDEX IF EXISTS uq_doctors_tenant_crm;
CREATE UNIQUE INDEX uq_doctors_tenant_crm
  ON doctors(tenant_id, council, crm, crm_uf)
  WHERE crm IS NOT NULL;
