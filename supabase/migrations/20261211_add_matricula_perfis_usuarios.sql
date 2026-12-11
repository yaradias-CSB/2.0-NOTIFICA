-- Migração: adiciona a coluna textual `matricula` em `public.perfis_usuarios`.
-- IMPORTANTE: Este arquivo não foi executado no Supabase.
-- Execute a consulta de diagnóstico de duplicidades antes de avaliar qualquer futura regra de unicidade.

-- 1) Coluna TEXT nullable para preservar zeros à esquerda e não presumir formato ou tamanho fixo.
ALTER TABLE IF EXISTS public.perfis_usuarios
  ADD COLUMN IF NOT EXISTS matricula TEXT NULL;

COMMENT ON COLUMN public.perfis_usuarios.matricula IS
  'Matrícula funcional do usuário armazenada como texto livre (preserva zeros à esquerda). Editável apenas por Administradores.';

-- 2) Índice não-único parcial para busca e auditoria de duplicidades sem bloquear registros existentes.
CREATE INDEX IF NOT EXISTS idx_perfis_usuarios_matricula
  ON public.perfis_usuarios (BTRIM(matricula))
  WHERE matricula IS NOT NULL AND BTRIM(matricula) <> '';

-- 3) Consulta diagnóstica somente leitura (execute antes de criar qualquer índice UNIQUE):
-- SELECT
--   BTRIM(matricula) AS matricula_normalizada,
--   COUNT(*) AS quantidade,
--   ARRAY_AGG(id ORDER BY email) AS usuario_ids,
--   ARRAY_AGG(email ORDER BY email) AS emails
-- FROM public.perfis_usuarios
-- WHERE matricula IS NOT NULL
--   AND BTRIM(matricula) <> ''
-- GROUP BY BTRIM(matricula)
-- HAVING COUNT(*) > 1
-- ORDER BY quantidade DESC, matricula_normalizada ASC;
