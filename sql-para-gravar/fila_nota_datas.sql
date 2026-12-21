-- Nota dos carros livres quando o cliente escreve as datas depois da transferência (fila-nota-dica.server.ts).
-- nota_datas_em: já ganhou a nota (ou não precisa mais). datas_marca: última mensagem do cliente já lida.
-- datas_varridas_em: trava de uma varredura a cada 5 min.
alter table fila_simulacao add column if not exists nota_datas_em timestamptz, add column if not exists datas_marca text;
alter table fila_atribuicao_config add column if not exists datas_varridas_em timestamptz;
