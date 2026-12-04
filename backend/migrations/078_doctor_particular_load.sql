-- =============================================================================
-- 078_doctor_particular_load.sql
-- CRMLAB-211 (D-344): carga UNICA dos medicos das requisicoes particulares do
-- Bitlab no cadastro + especialidade Nutricionista. SCHEMA.md §55. So DML,
-- IDEMPOTENTE — roda como dono das tabelas, fora do RLS (como a 071).
--
--  1. Semeia "Nutricionista" na lista de especialidades de todo laboratorio
--     (mesma normalizacao de `normalizeLookupName`).
--  2. Um medico por (conselho normalizado, numero, UF) das `lis_requisitions`
--     particulares (`insurance_type` = Particular; Convenio/Hibrido fora), com
--     medico identificado (3 a 10 digitos, UF de 2 letras) e nome. Nome = o da
--     requisicao mais recente. Conselho: vazio -> CRM; CRM/CRN/CRO/CRBM -> ele
--     mesmo; outro -> OUTRO (mesma regra de `lisCouncilSql`). Sem especialidade,
--     sem responsavel, created_by nulo. Quem ja existe (ativo ou inativo) fica
--     como esta (ON CONFLICT no indice unico da 077).
--
-- Medico que aparecer depois NAO entra sozinho (D-344 item 6).
-- =============================================================================

-- 1. Nutricionista em todo laboratorio.
INSERT INTO doctor_specialties (tenant_id, name, normalized_name)
SELECT t.id, 'Nutricionista', 'nutricionista'
  FROM tenants t
ON CONFLICT (tenant_id, normalized_name) DO NOTHING;

-- 2. Solicitantes das requisicoes particulares.
WITH particular AS (
  SELECT r.tenant_id,
         CASE
           WHEN NULLIF(btrim(r.requesting_doctor_council), '') IS NULL THEN 'CRM'
           WHEN upper(btrim(r.requesting_doctor_council)) IN ('CRM', 'CRN', 'CRO', 'CRBM')
             THEN upper(btrim(r.requesting_doctor_council))
           ELSE 'OUTRO'
         END AS council,
         r.requesting_doctor_crm AS crm,
         r.requesting_doctor_uf AS uf,
         btrim(r.requesting_doctor_name) AS name,
         r.requested_at,
         r.number
    FROM lis_requisitions r
   WHERE upper(btrim(r.insurance_type)) = 'PARTICULAR'
     AND r.requesting_doctor_crm ~ '^[0-9]{3,10}$'
     AND r.requesting_doctor_uf ~ '^[A-Z]{2}$'
     AND NULLIF(btrim(r.requesting_doctor_name), '') IS NOT NULL
),
latest AS (
  SELECT DISTINCT ON (tenant_id, council, crm, uf)
         tenant_id, council, crm, uf, left(name, 255) AS name
    FROM particular
   ORDER BY tenant_id, council, crm, uf, requested_at DESC NULLS LAST, number DESC
)
INSERT INTO doctors (tenant_id, name, council, crm, crm_uf, notes)
SELECT tenant_id, name, council, crm, uf,
       'Importado das requisições particulares do Bitlab (CRMLAB-211)'
  FROM latest
ON CONFLICT (tenant_id, council, crm, crm_uf) WHERE crm IS NOT NULL DO NOTHING;
