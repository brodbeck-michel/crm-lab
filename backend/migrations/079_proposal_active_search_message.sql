-- =============================================================================
-- 079_proposal_active_search_message.sql
-- CRMLAB-213 (D-345): marca do ultimo envio da mensagem de busca ativa
-- (Busca Ativa -> WhatsApp) na proposta. SCHEMA.md §56. So DDL. Idempotente.
-- =============================================================================

ALTER TABLE proposals ADD COLUMN IF NOT EXISTS active_search_message_at TIMESTAMPTZ NULL;
ALTER TABLE proposals ADD COLUMN IF NOT EXISTS active_search_message_by UUID NULL
  REFERENCES users(id) ON DELETE SET NULL;
