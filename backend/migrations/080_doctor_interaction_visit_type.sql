-- =============================================================================
-- 080_doctor_interaction_visit_type.sql
-- D-347: o registro manual da ficha do medico aceita o tipo `visita`, alem de
-- ligacao, e-mail e WhatsApp. SCHEMA.md §38. So troca o CHECK da 052: nenhuma
-- linha e alterada. Idempotente.
--
-- `visita` aqui e anotacao na ficha: NAO cria linha em `doctor_visits` e NAO
-- conta no Relatorio de Visitacao.
-- =============================================================================

ALTER TABLE doctor_interactions DROP CONSTRAINT IF EXISTS doctor_interactions_type_check;
ALTER TABLE doctor_interactions ADD CONSTRAINT doctor_interactions_type_check
  CHECK (type IN ('ligacao', 'email', 'whatsapp', 'visita'));
