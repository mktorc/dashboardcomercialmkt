-- Precificação: regras de leitura (RLS) avaliadas uma vez por consulta, não uma vez por linha.
-- Com "pode_ver_precificacao()" solto, o Postgres chama a função para cada linha lida: a Competitividade
-- (~13 mil coletas + ~22 mil tarifas + o join com competitors) levava ~6 s por página no navegador, contra ~1 s
-- sem RLS. Envolvida em (select ...), vira um InitPlan calculado uma vez. Mesmo acesso, só mais rápido.

alter policy "competitor snapshots email read" on public.competitor_price_snapshots using ((select pode_ver_precificacao()));
alter policy "our rate snapshots email read" on public.our_rate_snapshots using ((select pode_ver_precificacao()));
alter policy "competitors email read" on public.competitors using ((select pode_ver_precificacao()));
alter policy "competitor map email read" on public.competitor_category_map using ((select pode_ver_precificacao()));
alter policy "pricing study email read" on public.pricing_study_report using ((select pode_ver_precificacao()));
alter policy "pricing decisions email read" on public.pricing_decisions using ((select pode_ver_precificacao()));
alter policy "pricing forecast email read" on public.pricing_occupancy_forecast using ((select pode_ver_precificacao()));
alter policy "pricing pace email read" on public.pricing_occupancy_pace using ((select pode_ver_precificacao()));
alter policy "ntto chegadas pricing read" on public.ntto_chegadas using ((select pode_ver_precificacao()));
alter policy "promocoes aereas pricing read" on public.promocoes_aereas using ((select pode_ver_precificacao()));
alter policy "promocoes aereas datas pricing read" on public.promocoes_aereas_datas using ((select pode_ver_precificacao()));
alter policy "pricing suggestion log read" on public.pricing_suggestion_log using ((select pode_ver_precificacao()));
alter policy "pricing pattern email all" on public.pricing_pattern_settings
  using ((select pode_ver_precificacao()))
  with check ((select pode_ver_precificacao()));
