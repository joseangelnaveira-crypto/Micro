-- Seguridad (dic-2026). Pegar en el SQL Editor de Supabase. Es idempotente.
--
-- 1) Fecha de convocatoria: profiles solo la puede modificar el admin (RLS), así que para un
--    usuario normal el cambio se ignoraba sin error. En vez de abrir el UPDATE de profiles (eso
--    permitiría a cualquiera cambiarse role/status y hacerse admin), una función que SOLO toca
--    exam_date de tu propio perfil.
create or replace function public.set_exam_date(p_date date)
returns void
language sql security definer set search_path = public
as $$
  update public.profiles set exam_date = p_date where id = auth.uid();
$$;
revoke all on function public.set_exam_date(date) from public, anon;
grant execute on function public.set_exam_date(date) to authenticated;

-- 2) Solo una cuenta APROBADA puede escribir exámenes, estadísticas, notas y suscripciones
--    push (antes una cuenta pendiente podía escribir en su propio espacio). Leer y borrar lo
--    propio sigue igual.
drop policy if exists "exam_attempts_own" on public.exam_attempts;
create policy "exam_attempts_own" on public.exam_attempts
  for all using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.is_approved());

drop policy if exists "question_stats_own" on public.question_stats;
create policy "question_stats_own" on public.question_stats
  for all using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.is_approved());

drop policy if exists "push_subscriptions_own" on public.push_subscriptions;
create policy "push_subscriptions_own" on public.push_subscriptions
  for all using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.is_approved());

do $$
begin
  if to_regclass('public.question_notes') is not null then
    execute 'drop policy if exists "question_notes_own" on public.question_notes';
    execute 'create policy "question_notes_own" on public.question_notes
      for all using (user_id = auth.uid())
      with check (user_id = auth.uid() and public.is_approved())';
    -- Tope de tamaño para las notas (la app ya limita, esto es la red de seguridad).
    if not exists (select 1 from pg_constraint where conname = 'question_notes_note_len') then
      execute 'alter table public.question_notes add constraint question_notes_note_len check (char_length(note) <= 5000) not valid';
    end if;
  end if;
end $$;

-- 3) Tope de tamaño para los reportes de error.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'question_reports_reason_len') then
    alter table public.question_reports add constraint question_reports_reason_len check (char_length(reason) <= 2000) not valid;
  end if;
end $$;
