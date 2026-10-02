-- Add teams without replacing any existing team, submission, photo or score.
insert into rcy.teams(id,name)
select 'team'||lpad(n::text,2,'0'),'친바 '||n::text||'조'
from generate_series(7,12) n
on conflict(id) do nothing;

-- Invalidate public catalog caches in already-open browsers.
update rcy.public_state set epoch=gen_random_uuid(),version=gen_random_uuid() where id;
