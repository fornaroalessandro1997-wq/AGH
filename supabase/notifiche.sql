-- Avvio a orario dell'avviso serale: alle 18:30 italiane, con un secondo tentativo alle 18:50.
-- Il database usa l'ora UTC: si prova alle 16 e alle 17 e la funzione tiene solo le 18 italiane, estate e inverno.
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Parola segreta casuale tra il database e la funzione: nasce qui e nessuno deve copiarla.
do $$ begin
  if not exists (select 1 from vault.secrets where name = 'casa_orario') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'casa_orario');
  end if;
end $$;
create or replace function public.verifica_orario(p_segno text) returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from vault.decrypted_secrets where name = 'casa_orario' and decrypted_secret = p_segno) $$;
revoke all on function public.verifica_orario(text) from public, anon, authenticated;
grant execute on function public.verifica_orario(text) to service_role;

select cron.schedule('avviso-serale', '30,50 16,17 * * *', $$
  select net.http_post(
    url := 'https://uftjkgxvglxztmditrjb.supabase.co/functions/v1/avviso',
    headers := jsonb_build_object('content-type', 'application/json', 'x-casa-orario', (select decrypted_secret from vault.decrypted_secrets where name = 'casa_orario')),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000)
$$);
-- Il registro degli avvii non deve crescere all'infinito.
select cron.schedule('pulizia-registro', '10 3 * * 0', $$ delete from cron.job_run_details where end_time < now() - interval '30 days' $$);
