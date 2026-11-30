"""Coletor de promoções de passagens aéreas para Orlando/Miami.

Lê o RSS de busca dos blogs de promoção (grátis, sem login), fica só com matérias de promoção que citam Orlando ou
Miami, abre a matéria para achar preço por cidade e o período de viagem ("datas entre dezembro de 2026 e agosto
de 2027") e grava em public.promocoes_aereas (upsert pelo link). Alimenta o card "Promoções aéreas" da Prioridades.

Uso: SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... python3 scripts/precificacao/promocoes_aereas.py [--dry-run]
"""
from __future__ import annotations

import html
import json
import os
import re
import sys
import time
import urllib.parse
import urllib.error
import urllib.request
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime

UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120 Safari/537.36"

FONTES = {
    "melhores_destinos": "https://www.melhoresdestinos.com.br/?s={q}&feed=rss2",
    "passageiro_de_primeira": "https://www.passageirodeprimeira.com/?s={q}&feed=rss2",
}
BUSCAS = ["orlando", "miami"]

MESES = {
    "janeiro": 1, "fevereiro": 2, "março": 3, "marco": 3, "abril": 4, "maio": 5, "junho": 6,
    "julho": 7, "agosto": 8, "setembro": 9, "outubro": 10, "novembro": 11, "dezembro": 12,
}
COMPANHIAS = ["Latam", "Gol", "Azul", "American", "United", "Delta", "Copa", "Avianca", "TAP", "Aeroméxico"]

# Matéria de promoção: tem preço em R$ ou em milhas/pontos. Fora: notícias, hotéis, parques, cartões, seguro.
RE_PRECO_RS = re.compile(r"R\$\s?([\d.]+(?:,\d{2})?)")
RE_MILHAS = re.compile(r"([\d.]+)\s*mil\s+(?:milhas|pontos)|([\d.]{4,})\s+(?:milhas|pontos)", re.I)
RE_NAO_VOO = re.compile(r"hote|resort|ingresso|parque|cart[aã]o|seguro|cruzeiro|aluguel de carro|pacote", re.I)
RE_VOO = re.compile(r"passage|voo|voos|trecho|ida e volta|executiva|econ[oô]mica|milhas", re.I)


def baixar(url: str, timeout: int = 25) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Language": "pt-BR"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read().decode("utf-8", "replace")


def texto_limpo(h: str) -> str:
    h = re.sub(r"(?s)<(script|style)[^>]*>.*?</\1>", " ", h)
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", h))).strip()


def itens_rss(xml: str) -> list[dict]:
    out = []
    for bloco in re.findall(r"(?s)<item>(.*?)</item>", xml):
        def campo(tag: str) -> str:
            m = re.search(rf"(?s)<{tag}>(?:<!\[CDATA\[)?(.*?)(?:\]\]>)?</{tag}>", bloco)
            return html.unescape(m.group(1)).strip() if m else ""
        out.append({"titulo": campo("title"), "link": campo("link"), "pub": campo("pubDate"),
                    "descricao": texto_limpo(campo("description"))})
    return out


def numero(s: str) -> float:
    return float(s.replace(".", "").replace(",", "."))


def destinos_de(texto: str) -> list[str]:
    t = texto.lower()
    return [d for d in ("orlando", "miami") if d in t]


def eh_promocao_voo(titulo: str, descricao: str) -> bool:
    t = f"{titulo} {descricao}"
    if not destinos_de(t) and "estados unidos" not in t.lower() and "flórida" not in t.lower():
        return False
    if RE_NAO_VOO.search(titulo) and not RE_VOO.search(titulo):
        return False
    return bool(RE_PRECO_RS.search(titulo) or RE_MILHAS.search(titulo))


def tipo_preco(titulo: str) -> str:
    return "dinheiro" if RE_PRECO_RS.search(titulo) else "milhas"


def preco_min(texto: str, tipo: str) -> float | None:
    if tipo == "dinheiro":
        vals = [numero(v) for v in RE_PRECO_RS.findall(texto)]
        vals = [v for v in vals if v >= 300]  # descarta taxas/parcelas pequenas
    else:
        vals = []
        for mil, cheio in RE_MILHAS.findall(texto):
            vals.append(numero(mil) * 1000 if mil else numero(cheio))
    return min(vals) if vals else None


def preco_cidade(texto: str, cidade: str, tipo: str) -> float | None:
    """'Orlando a partir de R$ 3.469' / 'Orlando por R$ 3.469' / 'para Orlando ... 42 mil milhas'."""
    padrao = (rf"{cidade}[^.;\n]{{0,40}}?R\$\s?([\d.]+(?:,\d{{2}})?)" if tipo == "dinheiro"
              else rf"{cidade}[^.;\n]{{0,40}}?([\d.]+)\s*mil\s+(?:milhas|pontos)")
    m = re.search(padrao, texto, re.I)
    if not m:
        return None
    v = numero(m.group(1))
    return v if tipo == "dinheiro" else v * 1000


def periodo_viagem(texto: str, ref: datetime) -> tuple[str | None, str | None]:
    """'datas entre dezembro de 2026 e agosto de 2027' → ('2026-12-01', '2027-08-01')."""
    nomes = "|".join(MESES)
    m = re.search(rf"(?:datas?|viagens?|viajar|embarques?|ida)[^.]{{0,40}}?\b(?:entre|de)\s+({nomes})(?:\s+de\s+(\d{{4}}))?"
                  rf"\s+(?:e|a|até)\s+({nomes})(?:\s+de\s+(\d{{4}}))?", texto, re.I)
    if not m:
        m2 = re.search(rf"(?:datas?|viagens?|embarques?)[^.]{{0,30}}?\b(?:em|para)\s+({nomes})(?:\s+de\s+(\d{{4}}))?",
                       texto, re.I)
        if not m2:
            return None, None
        mes = MESES[m2.group(1).lower()]
        ano = int(m2.group(2)) if m2.group(2) else (ref.year if mes >= ref.month else ref.year + 1)
        d = f"{ano:04d}-{mes:02d}-01"
        return d, d
    m1, a1, m2_, a2 = m.group(1).lower(), m.group(2), m.group(3).lower(), m.group(4)
    mes1, mes2 = MESES[m1], MESES[m2_]
    ano2 = int(a2) if a2 else (int(a1) if a1 else ref.year)
    ano1 = int(a1) if a1 else (ano2 if mes1 <= mes2 else ano2 - 1)
    if not a1 and not a2 and mes1 < ref.month:  # sem ano: período no futuro
        ano1 += 1
        ano2 += 1
    return f"{ano1:04d}-{mes1:02d}-01", f"{ano2:04d}-{mes2:02d}-01"


def companhia_de(texto: str) -> str | None:
    for c in COMPANHIAS:
        if re.search(rf"\b{c}\b", texto, re.I):
            return c
    return None


def analisar(item: dict, fonte: str, corpo: str) -> dict | None:
    titulo, desc = item["titulo"], item["descricao"]
    if not eh_promocao_voo(titulo, desc):
        return None
    # Recorta o miolo da matéria (a página tem menus e "leia também" com outras cidades).
    i = corpo.find(desc[:60]) if desc else -1
    miolo = corpo[i:i + 4000] if i >= 0 else corpo[:6000]
    texto = f"{titulo}. {desc}. {miolo}"
    destinos = destinos_de(f"{titulo} {desc} {miolo[:1500]}")
    if not destinos:
        return None
    tipo = tipo_preco(titulo)
    try:
        pub = parsedate_to_datetime(item["pub"]).astimezone(timezone.utc)
    except Exception:
        pub = datetime.now(timezone.utc)
    de, ate = periodo_viagem(texto, pub)
    return {
        "link": item["link"],
        "fonte": fonte,
        "titulo": titulo,
        "publicado_em": pub.isoformat(),
        "destinos": destinos,
        "tipo": tipo,
        # Texto da matéria primeiro: o título costuma dar o "a partir de" de outra cidade (ex.: Tampa).
        "preco_orlando": (preco_cidade(miolo, "orlando", tipo) or preco_cidade(texto, "orlando", tipo))
        if "orlando" in destinos else None,
        "preco_miami": (preco_cidade(miolo, "miami", tipo) or preco_cidade(texto, "miami", tipo))
        if "miami" in destinos else None,
        "preco_min": preco_min(f"{titulo}. {desc}", tipo),
        "companhia": companhia_de(f"{titulo} {desc}"),
        "viagem_de": de,
        "viagem_ate": ate,
        "resumo": desc[:400] or None,
    }


# ---------------- Datas exatas (Melhores Destinos) ----------------
# A matéria embute `var promo = {"key": ...}`; com a chave, o serviço de tarifas do próprio site devolve, por
# origem→destino, os meses e as datas de ida/volta com preço. Leitura autorizada pelo usuário (30/11/2026).
MD_API = "https://passagensaereas.melhoresdestinos.com.br"
DESTINOS_COD = {"ORL": "orlando", "MIA": "miami"}
# Principais origens (limita o volume de chamadas). Outras origens da promoção ficam de fora.
ORIGENS = {"SAO", "RIO", "BHZ", "BSB", "CPQ", "VCP", "REC", "FOR", "SSA", "POA", "CWB", "GYN", "FLN", "MAO", "BEL"}
PAUSA_API = 0.8
chamadas_api = 0
_cache_datas: dict[str, list[dict]] = {}


def extrair_key(bruto: str) -> str | None:
    m = re.search(r'var\s+promo\s*=\s*(\{.*?\});', bruto, re.S)
    if not m:
        return None
    try:
        p = json.loads(m.group(1))
    except Exception:
        return None
    if not p.get("active") or not p.get("has_prices") or p.get("publication_type") != "air_tickets":
        return None
    return p.get("key")


def api_json(caminho: str) -> dict:
    """GET no serviço de tarifas, devagar; em 503/429 espera e tenta de novo (até 3 vezes)."""
    global chamadas_api
    url = caminho if caminho.startswith("http") else MD_API + caminho
    for tentativa in range(4):
        chamadas_api += 1
        time.sleep(PAUSA_API * (1 + tentativa * 5))
        try:
            return json.loads(baixar(url))
        except urllib.error.HTTPError as e:
            if e.code not in (429, 503) or tentativa == 3:
                raise
    raise RuntimeError("inalcançável")


def data_iso(dm: str, ano: int) -> str:
    d, m = (int(x) for x in dm.split("/"))
    return f"{ano:04d}-{m:02d}-{d:02d}"


def linhas_do_mes(mes: dict, base: dict) -> list[dict]:
    """Datas de um mês do passagens_json. 'departure' vem sem ano: usa o ano do mês; a volta vira o ano se cair
    em mês anterior ao da ida (ida 28/12, volta 5/1)."""
    out = []
    for x in mes.get("dates") or []:
        ano = int(mes["year"])
        ida = data_iso(x["departure"], ano)
        mi, mv = int(x["departure"].split("/")[1]), int(x["arrival"].split("/")[1])
        volta = data_iso(x["arrival"], ano + 1 if mv < mi else ano)
        out.append({**base, "ida": ida, "volta": volta, "estadia": x.get("stay"), "preco": x.get("price"),
                    "moeda": x.get("price_currency"), "cia": x.get("airline_code"),
                    "provider": x.get("provider_name"), "bagagem": x.get("luggage_type")})
    return out


def datas_da_promo(key: str, link: str) -> list[dict]:
    # Matérias diferentes podem usar a mesma promoção (mesma key): consulta uma vez só.
    if key in _cache_datas:
        return _cache_datas[key]
    _cache_datas[key] = []
    try:
        resumo = api_json(f"/cheapest_prices_json?key={urllib.parse.quote(key)}")
    except Exception as e:
        print(f"[aviso] resumo {key}: {e}", file=sys.stderr)
        return []
    rotas = {(r["from_city_code"], r["from_city_name"], r["to_city_codes"]) for r in resumo.get("resumo_tarifas_ativas") or []
             if r.get("to_city_codes") in DESTINOS_COD and r.get("from_city_code") in ORIGENS}
    out: list[dict] = []
    for orig, nome, dest in sorted(rotas):
        base = {"promo_key": key, "link": link, "origem_code": orig, "origem_nome": nome, "destino": dest}
        try:
            d = api_json(f"/passagens_json/{orig}/{dest}/?key={urllib.parse.quote(key)}")
        except Exception as e:
            print(f"[aviso] {orig}->{dest}: {e}", file=sys.stderr)
            continue
        for mes in d.get("months") or []:
            if not mes.get("dates") and mes.get("dates_link"):
                try:
                    det = api_json(mes["dates_link"])
                    mes = next((m for m in det.get("months") or [] if m.get("dates")), mes)
                except Exception as e:
                    print(f"[aviso] {orig}->{dest} {mes.get('month')}: {e}", file=sys.stderr)
            out.extend(linhas_do_mes(mes, base))
    _cache_datas[key] = melhor_por_ida(out)
    return _cache_datas[key]


def melhor_por_ida(linhas: list[dict]) -> list[dict]:
    """Uma linha por origem→destino→dia de ida: a volta mais barata (desempate: estadia mais curta)."""
    melhor: dict[tuple, dict] = {}
    for r in linhas:
        k = (r["origem_code"], r["destino"], r["ida"])
        atual = melhor.get(k)
        chave = (r["preco"] if r["preco"] is not None else float("inf"), r.get("estadia") or 0)
        if atual is None or chave < (atual["preco"] if atual["preco"] is not None else float("inf"),
                                     atual.get("estadia") or 0):
            melhor[k] = r
    return sorted(melhor.values(), key=lambda r: (r["ida"], r["origem_code"], r["destino"]))


def coletar(dias: int = 30) -> tuple[list[dict], list[dict]]:
    limite = time.time() - dias * 86400
    vistos: set[str] = set()
    linhas: list[dict] = []
    todas_datas: list[dict] = []
    for fonte, url in FONTES.items():
        for q in BUSCAS:
            try:
                xml = baixar(url.format(q=urllib.parse.quote(q)))
            except Exception as e:  # uma fonte fora não derruba a outra
                print(f"[aviso] {fonte}/{q}: {e}", file=sys.stderr)
                continue
            for it in itens_rss(xml):
                if not it["link"] or it["link"] in vistos:
                    continue
                vistos.add(it["link"])
                try:
                    if parsedate_to_datetime(it["pub"]).timestamp() < limite:
                        continue
                except Exception:
                    pass
                if not eh_promocao_voo(it["titulo"], it["descricao"]):
                    continue
                try:
                    bruto = baixar(it["link"])
                except Exception as e:
                    print(f"[aviso] matéria {it['link']}: {e}", file=sys.stderr)
                    bruto = ""
                linha = analisar(it, fonte, texto_limpo(bruto))
                time.sleep(1)
                if not linha:
                    continue
                key = extrair_key(bruto) if fonte == "melhores_destinos" else None
                nova_key = bool(key) and key not in _cache_datas
                datas = datas_da_promo(key, it["link"]) if key else []
                linha["promo_key"] = key
                if datas:
                    # Datas exatas mandam: período e preço por cidade saem da tabela de trechos.
                    linha["viagem_de"] = min(d["ida"] for d in datas)[:8] + "01"
                    linha["viagem_ate"] = max(d["ida"] for d in datas)[:8] + "01"
                    for cod, campo in (("ORL", "preco_orlando"), ("MIA", "preco_miami")):
                        ps = [d["preco"] for d in datas if d["destino"] == cod]
                        linha[campo] = min(ps) if ps else None
                    if nova_key:
                        todas_datas.extend(datas)
                if not datas:  # só serve com datas exatas
                    continue
                linhas.append(linha)
    return linhas, todas_datas


def rest(metodo: str, caminho: str, corpo=None, prefer: str = "return=minimal") -> None:
    chave = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
    req = urllib.request.Request(os.environ["SUPABASE_URL"].rstrip("/") + "/rest/v1/" + caminho,
                                 data=json.dumps(corpo).encode() if corpo is not None else None, method=metodo,
                                 headers={"apikey": chave, "Authorization": f"Bearer {chave}",
                                          "Content-Type": "application/json", "Prefer": prefer})
    urllib.request.urlopen(req, timeout=60).read()


def gravar(linhas: list[dict], datas: list[dict]) -> None:
    rest("POST", "promocoes_aereas?on_conflict=link", linhas, "resolution=merge-duplicates,return=minimal")
    # Foto nova por promoção: apaga as datas antigas da chave e grava as atuais (tarifas mudam/somem).
    for key in {d["promo_key"] for d in datas}:
        rest("DELETE", f"promocoes_aereas_datas?promo_key=eq.{urllib.parse.quote(key)}")
        lote = [d for d in datas if d["promo_key"] == key]
        for i in range(0, len(lote), 500):
            rest("POST", "promocoes_aereas_datas", lote[i:i + 500])


def main() -> None:
    t0 = time.time()
    linhas, datas = coletar()
    print(f"{len(linhas)} promoções Orlando/Miami com datas exatas · {len(datas)} datas · "
          f"{chamadas_api} chamadas à API de tarifas · {time.time() - t0:.0f}s")
    for l in linhas:
        print(f"- {l['publicado_em'][:10]} {l['destinos']} {l['tipo']} min={l['preco_min']} "
              f"orl={l['preco_orlando']} mia={l['preco_miami']} viagem={l['viagem_de']}→{l['viagem_ate']} | {l['titulo'][:80]}")
    if "--dry-run" in sys.argv or not linhas:
        return
    gravar(linhas, datas)
    print("gravado")


if __name__ == "__main__":
    main()
