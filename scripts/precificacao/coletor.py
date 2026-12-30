"""Coleta cotações públicas de concorrentes (sem login e sem preencher dados pessoais) para competitor_price_snapshots. Só inserção.

Fontes implementadas: UP Rent a Car e Allycar (motor de reservas HQ público, passo "Veículos") e Florida Rental Car (a cotação por data
exige nome e WhatsApp: vêm das variáveis FLORIDA_NOME e FLORIDA_WHATSAPP, contato real da equipe; nunca dados falsos; só lê telas) e Avis
e Budget (avislac.com e budgetlac.com: API pública da própria página de resultados, em USD, sempre o Seguro Essencial) e National e
Alamo e Enterprise (nationalcar.com/pt, alamo.com/pt e enterprise.com/pt, Enterprise Holdings: mesma API do formulário, como convidado, tarifa base sem taxas, em USD;
"Minivan" = média da Minivan 7 e da 8 passageiros) e DiscoverCars (robô pago da Apify, APIFY_TOKEN: Hertz, Sixt, Thrifty, Dollar,
Europcar, Avis e Budget numa busca só; pareamento pelo modelo do carro, igual à nossa frota).
Fora, de propósito: rentcars.com, sixt.com.br (Cloudflare), hertz.com.br (Imperva) e budget.com (captcha): bloqueiam acesso automatizado,
não se contorna.

Uso:
  python3 scripts/precificacao/coletor.py up|ally|florida|avis|budget|thrifty|dollar|national|alamo|enterprise|discovercars|nosso|todos            # só mostra o que seria coletado (nada é gravado)
  python3 scripts/precificacao/coletor.py up|ally|florida|avis|budget|thrifty|dollar|national|alamo|enterprise|discovercars|nosso|todos --gravar   # grava no Supabase
  "nosso" = cotação do nosso próprio site (orlandorentcar.com), gravada em our_rate_snapshots com source "site_cotacao".
  Opções: --retirada 2027-01-13 --devolucao 2027-01-17 (período exato: uma cotação com essas diárias)
          --datas 2027-03-10,2027-03-17   --dias 7   --semanas 18 (retiradas a cada 7 dias a partir de --inicio; padrão: hoje + 3 dias)
  --sem-tarifa: coleta TODAS as datas, de hoje + 3 dias até o dia anterior ao primeiro dia programado do HQ, que ainda não têm tarifa
  gravada (preenche o que o HQ não cobre com a cotação do site; lê o banco, então precisa das credenciais como --gravar).
Requer playwright (pip install playwright && playwright install chromium) e, com --gravar, SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY.
Cada coleta é uma linha nova; o mapa de categorias fica em scripts/precificacao/mapa_categorias.json (null = ainda não mapeada,
a coleta fica registrada mas não entra em nenhuma comparação). Equivalência é sempre "parcial" aqui: taxas e proteções são excluídas
pelo concorrente e a franquia de km não é informada; nunca se marca "equivalente" sem evidência.

Extras: alguns concorrentes cobram motorista adicional e bebê conforto (cadeirinha), outros não. O preço gravado é SEMPRE o da cotação (veículo,
sem taxas e seguros); os extras são lidos no passo "Características" do próprio motor, na mesma data (nada é preenchido nem enviado: só se
lê a tela) e gravados à parte, em equivalence_notes (concorrentes) e em season (nosso site), no formato
"extras: motorista=29.99/uma_vez; bebe=5.99/dia; bebe_nome=...". A tela soma 1 motorista adicional e 1 bebê conforto (cadeirinha se não
houver bebê conforto) quando o usuário marca a opção. Grátis = 0. Sem leitura dos extras, a nota diz "extras não coletados".
"""
import json, re, sys, time
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))

MAPA = Path(__file__).parent / "mapa_categorias.json"
UA = "Mozilla/5.0 (compatible; price-research; low-volume)"
PAUSA = 6  # segundos entre consultas: poucas e devagar
UP_URL = ("https://uprentcar.com/reservations-orlando/?target_step=2&forced_locale=pt&pick_up_location_tenant=orlando"
          "&pick_up_location=2&return_location=2&pick_up_date={ini}&pick_up_time=10:00&return_date={fim}&return_time=10:00")
UP_LOCAL = "Orlando (Aeroporto MCO)"


# Toda busca sai como cliente do Brasil: navegador em português do Brasil, fuso de São Paulo e, onde o site pede, país de
# residência BR. (Os executores do GitHub ficam nos EUA: o IP não é brasileiro; o que o site permite declarar, declaramos.)
BR = dict(locale="pt-BR", timezone_id="America/Sao_Paulo", extra_http_headers={"Accept-Language": "pt-BR,pt;q=0.9"})


def num(s):
    """Número com vírgula ou ponto decimal: '39,00', '1.260,00', '71.58', '1,680.00'. O último separador, com 1 ou 2 dígitos depois, é o decimal."""
    s = s.strip()
    m = re.search(r"[.,](\d{1,2})$", s)
    if m:
        inteiro = re.sub(r"[.,]", "", s[: m.start()])
        return float(f"{inteiro}.{m.group(1)}")
    return float(re.sub(r"[.,]", "", s))


EXTRAS_TAG = "extras:"  # formato lido pela tela (parseExtras em src/lib/competitiveness.ts)
_NOME_MOTORISTA = re.compile(r"additional driver|motorista adicional", re.I)
_NOME_BEBE = re.compile(r"beb[êe] conforto|assento de beb[êe]|baby seat|infant seat", re.I)
_NOME_CADEIRA = re.compile(r"cadeirinha|assento infantil|child seat", re.I)
_PRECO_EXTRA = re.compile(r"\$\s?([\d.,]+)\s*(?:/\s*(dia|day)|(uma vez|one time))", re.I)
_GRATIS = re.compile(r"^(livre|free)$", re.I)
_IGNORAR = {"", "read more", "consulte mais informação", "select", "selected", "recommended", "(obrigatório)"}


def _preco_apos(linhas, i):
    """Preço do item que começa na linha i: (valor, 'dia'|'uma_vez'); grátis = (0, 'uma_vez'); None se não achar antes de outro item."""
    for ln in linhas[i + 1 : i + 10]:
        if ln.isdigit() or ln.lower() in _IGNORAR:
            continue
        m = _PRECO_EXTRA.search(ln)
        if m:
            return num(m.group(1)), "dia" if m.group(2) else "uma_vez"
        if _GRATIS.match(ln):
            return 0.0, "uma_vez"
        break  # começou outro item sem preço para este
    return None


def parse_extras(texto):
    """Lê o passo 'Características' do motor HQ: {'motorista': (valor, unidade), 'bebe': (valor, unidade), 'bebe_nome': str} ou None.
    Bebê conforto; se o motor não tiver, cadeirinha. Sem preço claro (nem 'grátis') de qualquer um dos dois, devolve None: nada é presumido."""
    linhas = [ln.strip() for ln in texto.replace("\xa0", " ").splitlines() if ln.strip()]
    ini = next((i for i, ln in enumerate(linhas) if re.match(r"(equipamentos e servi[çc]os|equipment & services)", ln, re.I)), None)
    if ini is None:
        return None
    fim = next((i for i in range(ini + 1, len(linhas)) if re.match(r"(descontos|discounts)", linhas[i], re.I)), len(linhas))
    sec = linhas[ini + 1 : fim]

    def achar(rx):
        for i, ln in enumerate(sec):
            if rx.search(ln) and not ln.startswith("$"):
                p = _preco_apos(sec, i)
                if p:
                    return ln, p
        return None

    motorista, bebe = achar(_NOME_MOTORISTA), achar(_NOME_BEBE) or achar(_NOME_CADEIRA)
    if not motorista or not bebe:
        return None
    return dict(motorista=motorista[1], bebe=bebe[1], bebe_nome=bebe[0])


def custo_extras(extras, dias):
    """Custo de 1 motorista adicional + 1 bebê conforto para `dias` diárias ('dia' multiplica; 'uma_vez' é fixo)."""
    def c(v):
        valor, unidade = v
        return valor * dias if unidade == "dia" else valor
    return round(c(extras["motorista"]) + c(extras["bebe"]), 2)


def _usd(v):
    return f"US$ {v:.2f}".replace(".", ",")


def _fmt_extra(v):
    valor, unidade = v
    return "grátis" if valor == 0 else _usd(valor) + (" /dia" if unidade == "dia" else " uma vez")


def nota_extras(it):
    """Nota com os extras lidos nesta data (formato lido pela tela) ou 'extras não coletados'. O preço da cotação não muda."""
    extras = it.get("extras")
    if not extras:
        return "extras não coletados (motorista adicional e bebê conforto desconhecidos)"
    def f(v):
        valor, unidade = v
        return f"{valor:.2f}/{unidade}"
    return f"{EXTRAS_TAG} motorista={f(extras['motorista'])}; bebe={f(extras['bebe'])}; bebe_nome={extras['bebe_nome']}; dias={it['dias']}"


def _extras_apos_escolher(pg, fr, texto_botao):
    """Escolhe o primeiro veículo disponível e lê os extras do passo seguinte (só leitura: nada é preenchido nem enviado)."""
    try:
        fr.locator(f"text={texto_botao}").first.click()
        pg.wait_for_load_state("networkidle", timeout=60000)
        pg.wait_for_timeout(6000)
        for f in pg.frames:
            if "step3" in f.url:
                return parse_extras(f.inner_text("body"))
    except Exception as e:
        print(f"  extras não coletados ({str(e)[:80]})")
    return None


ROTULOS = {"RECOMENDADO", "DISPONÍVEL", "DISPONIVEL", "CLASSE DE VEÍCULO", "CLASSE DE VEICULO", "CONSULTE MAIS INFORMAÇÃO"}
TITULO = re.compile(r"^[A-ZÀ-Ú0-9][A-ZÀ-Ú0-9 /+.\-]{2,40}$")


def parse_up(texto):
    """Lê o texto do passo 'Veículos' do motor HQ: [{categoria, diaria, total, dias, promo}]. O que não tiver preço fica de fora.
    A categoria é a primeira linha em maiúsculas do bloco (descartados rótulos como 'Recomendado' e 'Disponível')."""
    out = []
    for bloco in texto.replace("\xa0", " ").split("Alugar Este Veículo"):
        m_dia = re.search(r"\$\s?([\d.,]+)\s*/\s*dia", bloco)
        m_tot = re.search(r"\$\s?([\d.,]+)\s*total para\s*(\d+)\s*Dias", bloco)
        if not m_dia or not m_tot:
            continue
        cabeca = bloco[:m_dia.start()]
        linhas = [ln.strip() for ln in cabeca.splitlines() if ln.strip()]
        categoria = next((ln for ln in linhas if TITULO.match(ln) and ln not in ROTULOS), "")
        if not categoria:  # texto em uma linha só (sem quebras): "... Disponível NOME MODELOS; ..."
            m = re.search(r"(?:Disponível\s+)?([A-ZÀ-Ú][A-ZÀ-Ú0-9 /+-]{2,40}?)\s+MODELOS?;", cabeca)
            categoria = m.group(1).strip() if m else ""
        diaria, total, dias = num(m_dia.group(1)), num(m_tot.group(1)), int(m_tot.group(2))
        if categoria and diaria > 0 and total > 0:
            out.append(dict(categoria=categoria, diaria=diaria, total=total, dias=dias, promo="PRECO PROMOCIONAL" in cabeca.upper()))
    return out


def coleta_up(pickups, dias):
    from playwright.sync_api import sync_playwright
    res = []
    with sync_playwright() as p:
        b = p.chromium.launch()
        pg = b.new_page(user_agent=UA, **BR)
        for d in pickups:
            fim = d + timedelta(days=dias)
            agora = datetime.now(timezone.utc)
            pg.goto(UP_URL.format(ini=d.isoformat(), fim=fim.isoformat()), wait_until="networkidle", timeout=90000)
            pg.wait_for_timeout(5000)
            texto, f2 = "", None
            for fr in pg.frames:
                if "hqrentals.app/public/car-rental/reservations/step2" in fr.url:
                    texto, f2 = fr.inner_text("body"), fr
            itens = parse_up(texto)
            url = pg.url
            extras = _extras_apos_escolher(pg, f2, "Alugar Este Veículo") if itens and f2 else None
            print(f"{d}: {len(itens)} categorias com preço; extras: {'lidos' if extras else 'NÃO lidos'}")
            for it in itens:
                res.append(dict(it, retirada=d, devolucao=fim, coletado_em=agora, url=url, extras=extras))
            time.sleep(PAUSA)
        b.close()
    return res


ALLY_LOCAL = "Orlando (Aeroporto MCO)"


def parse_ally(texto):
    """Lê o passo 'Vehicles' do motor HQ do Allycar: [{categoria, diaria, total, dias, promo, tipo}]. Sem preço = fora."""
    # A página vem em português (navegador pt-BR) ou em inglês: aceita os dois.
    resto = re.split(r"Available Vehicle Classes|Classe de Veículo Disponível", texto.replace("\xa0", " "), maxsplit=1)[-1]
    out = []
    for bloco in re.split(r"\bContinue\b|\bProsseguir\b", resto):
        m_dia = re.search(r"\$\s?([\d.,]+)\s*/\s*(?:day|dia)", bloco)
        m_tot = re.search(r"\$\s?([\d.,]+)\s*total (?:for|para)\s*(\d+)\s*(?:Days|Dias)", bloco)
        linhas = [ln.strip() for ln in bloco.splitlines() if ln.strip()]
        if not (m_dia and m_tot and linhas):
            continue
        tipo = next((ln for ln in linhas if re.search(r"\d\+?\s*(?:Seats|Assentos)", ln)), "")
        diaria, total, dias = num(m_dia.group(1)), num(m_tot.group(1)), int(m_tot.group(2))
        if diaria > 0 and total > 0:
            out.append(dict(categoria=linhas[0], tipo=re.sub(r"\s+", " ", tipo), diaria=diaria, total=total, dias=dias, promo=False))
    return out


def coleta_ally(pickups, dias):
    from playwright.sync_api import sync_playwright
    res = []
    with sync_playwright() as p:
        b = p.chromium.launch()
        pg = b.new_page(user_agent=UA, **BR)
        for d in pickups:
            fim = d + timedelta(days=dias)
            agora = datetime.now(timezone.utc)
            # A home deixou de repassar as datas ao motor HQ (dez/2026): abre o motor direto e preenche a etapa 1.
            pg.goto("https://allycar.com/booking.html", wait_until="load", timeout=90000)
            fr1 = pg.frame_locator("iframe[src*='hqrentals']")
            fr1.locator("[name=pick_up_date]").wait_for(state="attached", timeout=60000)
            pg.wait_for_timeout(2000)
            f1 = next(f for f in pg.frames if "reservations/step1" in f.url)
            f1.evaluate("v => { for (const [n, x] of v) document.querySelector(`[name=${n}]`).value = x; }",
                        [["pick_up_date", d.isoformat()], ["pick_up_time", "10:00"], ["return_date", fim.isoformat()], ["return_time", "10:00"]])
            f1.locator("text=/Próximo Passo|Next Step/").first.click()
            pg.wait_for_timeout(8000)
            texto, f2 = "", None
            for fr in pg.frames:
                if "hqrentals.app/public/car-rental/reservations/step2" in fr.url:
                    texto, f2 = fr.inner_text("body"), fr
            itens = parse_ally(texto)
            botao = "Prosseguir" if "Prosseguir" in texto else "Continue"
            extras = _extras_apos_escolher(pg, f2, botao) if itens and f2 else None
            print(f"Allycar {d}: {len(itens)} categorias com preço; extras: {'lidos' if extras else 'NÃO lidos'}")
            for it in itens:
                res.append(dict(it, retirada=d, devolucao=fim, coletado_em=agora, url="https://allycar.com/booking.html", extras=extras))
            time.sleep(PAUSA)
        b.close()
    return res


FLORIDA_URL = ("https://reservas.floridarentalcar.com.br/reserva?pickupLocation=mco&returnLocation=mco&pickupDate={ini}&pickupTime=10%3A00"
               "&returnDate={fim}&returnTime=10%3A00")
FLORIDA_LOCAL = "Orlando (Aeroporto MCO)"


def _usd_br(s):
    """'1.234,56' -> 1234.56 (valores em dólar no formato brasileiro, como a Florida exibe)."""
    return float(s.replace(".", "").replace(",", "."))


def parse_florida(texto, dias=7):
    """Lê o passo 'Escolha sua categoria' da Florida Rental Car: [{categoria, diaria, diaria_cheia, total, dias, promo, tipo}].
    Desde 29/11/2026 o carro disponível mostra 'Por dia, com taxas' + 'Total US$ X por N diárias, taxas incluídas' (sem cupom e sem
    preço sem taxas); 'Valor da diária' ficou só nos esgotados. Layout antigo (diária cheia e com cupom) segue aceito. Sem preço = fora."""
    out = []
    for bloco in texto.replace("\xa0", " ").split("Escolher →")[:-1]:
        linhas = [ln.strip() for ln in bloco.splitlines() if ln.strip()]
        rotulo = next((r for r in ("Por dia, com taxas", "Valor da diária") if r in linhas), None)
        if not rotulo:
            continue
        j = linhas.index(rotulo)
        lugares = [i for i, ln in enumerate(linhas[:j]) if "lugares" in ln]
        precos = [_usd_br(m) for ln in linhas[j + 1:j + 3] for m in re.findall(r"US\$\s*([\d.,]+)/dia", ln)]
        if not lugares or lugares[-1] < 2 or not precos:
            continue
        cheia, diaria = precos[0], precos[-1]
        if diaria <= 0:
            continue
        it = dict(categoria=linhas[lugares[-1] - 2], diaria=diaria, diaria_cheia=cheia, total=round(diaria * dias, 2), dias=dias,
                  promo=diaria < cheia)
        m = re.search(r"Total US\$\s*([\d.,]+) por (\d+) diárias, taxas incluídas", "\n".join(linhas[j:]))
        if m:
            it.update(total=_usd_br(m.group(1)), dias=int(m.group(2)), taxas_incluidas=True,
                      tipo="preço COM taxas (o site só mostra o valor com taxas incluídas)")
        out.append(it)
    return out


def parse_extras_florida(texto):
    """Extras do passo 'Personalize sua viagem' da Florida: cadeirinha infantil (bebê conforto) por locação. Motorista adicional não é
    listado entre os adicionais (grátis/não cobrado à parte = 0). Sem a cadeirinha na tela = None ('extras não coletados')."""
    t = texto.replace("\xa0", " ")
    m = re.search(r"Cadeirinha infantil.*?\+\s*US\$\s*([\d.,]+)\s*(por locação|/dia)", t, re.S)
    if not m:
        return None
    unidade = "uma_vez" if m.group(2) == "por locação" else "dia"
    return {"motorista": (0.0, "uma_vez"), "bebe": (_usd_br(m.group(1)), unidade), "bebe_nome": "Cadeirinha infantil"}


def coleta_florida(pickups, dias):
    """Cotação pública da Florida Rental Car. O site exige nome e WhatsApp reais antes de mostrar preço por data: vêm de
    FLORIDA_NOME e FLORIDA_WHATSAPP (contato da própria equipe; nunca dados falsos). Só lê telas: nada é reservado nem pago."""
    import os
    from playwright.sync_api import sync_playwright
    nome, fone = os.environ.get("FLORIDA_NOME"), os.environ.get("FLORIDA_WHATSAPP")
    if not (nome and fone):
        raise RuntimeError("defina FLORIDA_NOME e FLORIDA_WHATSAPP (contato real da equipe) para coletar a Florida Rental Car")
    res, extras, tentativas = [], None, 0
    with sync_playwright() as p:
        b = p.chromium.launch()
        pg = b.new_page(user_agent=UA, viewport={"width": 1280, "height": 900}, **BR)
        # Data pulada (página presa em "Escolha sua categoria") volta para o fim da fila uma vez, com página nova.
        fila, refeitas = list(pickups), set()
        for d in fila:
            fim = d + timedelta(days=dias)
            agora = datetime.now(timezone.utc)
            pg.goto(FLORIDA_URL.format(ini=d.isoformat(), fim=fim.isoformat()), timeout=60000)
            pg.wait_for_timeout(3000)
            # Desde 18/11/2026 o site abre com "Começar reserva →" + formulário de contato e, depois do contato, já busca os carros
            # sozinho (sem a tela do "Consultar carros"). Reage ao que estiver na tela até a lista aparecer: contato, botão de
            # início ou "Consultar carros" (fluxo antigo). Página lenta ou travada: pula só esta data, não a coleta toda.
            lista, contato_enviado = False, False
            for _ in range(45):
                if pg.query_selector("text=Valor da diária"):
                    lista = True
                    break
                # Desde 10/12/2026 o campo de nome é autocomplete="name" (antes "given-name"): aceita os dois.
                campo_nome = "dialog[open] input[autocomplete=name], dialog[open] input[autocomplete=given-name]"
                dialogo = pg.query_selector(campo_nome)
                consultar = pg.query_selector("button:has-text('Consultar carros'):not([disabled])")
                inicio = pg.query_selector(".intro-launcher button")
                # Desde 29/11/2026: aviso opcional do TikTok (Recusar/Permitir); recusa quando não há formulário por cima.
                recusar = pg.query_selector("button:text-is('Recusar')")
                if recusar and recusar.is_visible() and not pg.query_selector("dialog[open]"):
                    recusar.click()
                if dialogo and not contato_enviado:
                    pg.fill(campo_nome, nome)
                    pg.fill("dialog[open] input[type=tel]", fone)
                    # Desde 21/11/2026: checkbox obrigatório de consentimento; sem ele o botão fica desabilitado.
                    for cb in pg.query_selector_all("dialog[open] input[type=checkbox][required]"):
                        if not cb.is_checked():
                            cb.check()
                    pg.click("dialog[open] button[type=submit], dialog[open] button:has-text('Começar reserva')")
                    contato_enviado = True
                elif consultar and consultar.is_visible():
                    consultar.click()
                elif inicio and inicio.is_visible() and not pg.query_selector("dialog[open]"):
                    inicio.click()
                pg.wait_for_timeout(2000)
            if not lista:
                erro = pg.query_selector("dialog[open] .form-error, [role=alert]")
                print(f"  {d}: lista de carros não apareceu em 90 s, data pulada"
                      + (f" (aviso do site: {erro.inner_text()[:100]!r})" if erro else f" (tela: {pg.inner_text('body')[:160]!r})")
                      + ("" if d in refeitas else "; tenta de novo no fim"))
                if d not in refeitas:
                    refeitas.add(d)
                    fila.append(d)
                pg.close()
                pg = b.new_page(user_agent=UA, viewport={"width": 1280, "height": 900}, **BR)
                continue
            try:  # a lista demora a carregar em algumas datas ("Carregando os carros disponíveis…"): espera os preços, não um tempo fixo
                pg.wait_for_selector("text=Valor da diária", timeout=60000)
                pg.wait_for_timeout(2000)
            except Exception:
                print(f"  {d}: lista de carros não carregou em 60 s")
            itens = parse_florida(pg.inner_text("body"), dias)
            if not itens and not res:  # lista na tela mas nada lido: mostra o trecho para ajustar o parser ao layout novo
                t = pg.inner_text("body")
                k = t.find("Valor da diária")
                print(f"  {d}: lista sem preços lidos; trecho da tela: {t[max(0, k - 600):k + 900]!r}")
            # os adicionais são os mesmos em todas as datas: lidos uma vez só, tentando nas datas seguintes se a leitura falhar
            if itens and extras is None and tentativas < 3:
                tentativas += 1
                try:
                    pg.get_by_role("button", name="Escolher").first.click()
                    pg.wait_for_selector("text=Cadeirinha infantil", timeout=30000)
                    extras = parse_extras_florida(pg.inner_text("body"))
                    if extras is None:
                        print(f"  extras não encontrados na tela ({pg.url}): {pg.inner_text('body')[:300]!r}")
                except Exception as e:
                    print(f"  extras não coletados ({str(e)[:80]})")
            print(f"Florida Rental Car {d}: {len(itens)} categorias com preço; extras: {'lidos' if extras else 'NÃO lidos'}")
            for it in itens:
                res.append(dict(it, retirada=d, devolucao=fim, coletado_em=agora, url="https://reservas.floridarentalcar.com.br/reserva",
                                extras=extras))
            time.sleep(PAUSA)
        b.close()
    return res


AVIS_HOME = "https://www.avislac.com/pt/aluguel-carros-avis-estados-unidos/"
AVIS_SITE = "5832056d-5860-4be9-b6eb-3b240ebe61c8"
AVIS_LOCAL = "Orlando (Aeroporto MCO)"
BUDGET_HOME = "https://www.budgetlac.com/pt/aluguel-carros-budget-estados-unidos/"
BUDGET_SITE = "37e9c2b0-2aa5-1f02-5e62-8dda698509c7"
BUDGET_LOCAL = "Orlando (Aeroporto MCO)"
# avislac.com e budgetlac.com são a mesma plataforma (Avis Budget Group, América Latina): a página de resultados pede uma chave de
# busca e depois a disponibilidade à API do próprio site; fazemos o mesmo, de dentro da página (mesma origem), com moeda USD.
# Só leitura: nada é reservado nem pago. O budget.com (EUA) bloqueia acesso automatizado com captcha: não se contorna.
_AVIS_JS = """async ([ini, fim, site]) => {
  const loc = {code: "MCO", name: "Aeroporto Internacional de Orlando, (MCO), Orlando, Flórida, Estados Unidos",
               latitude: 28.4311577, longitude: -81.307904, countryCode: "US"};
  const h = {language: "pt", currency: "USD", country: "BR", browser: "Chrome", os: "MacOS", device: "Desktop", timezone: "UTC-3",
             "content-type": "application/json", accept: "application/json, text/plain, */*"};
  const q = {siteId: site, pickupUbication: loc, returnUbication: loc,
             pickupDate: ini + "T10:00:00.00", returnDate: fim + "T10:00:00.00", flags: [], discountClientCodes: {},
             filters: {agentIsLogged: false, IsLandingPage: false, pagination: {pageSize: 30, page: 1}, filter: {filterTypes: {}}, sortBy: ""}};
  const k = await (await fetch("/api/search/GenerateSearchKeyCarCommand", {method: "POST", headers: h, body: JSON.stringify({command: q})})).json();
  const r = await fetch("/api/search/SearchAvailabilityQuery", {method: "POST", headers: h, body: JSON.stringify({
    headers: {"content-type": "application/json", Language: "pt", Currency: "USD", Country: "BR", Os: "MacOS", Device: "Desktop",
              Browser: "Chrome", TimeZone: "UTC-3", TransactionId: k}, data: {query: q}})});
  return await r.json();
}"""


def parse_avis(j):
    """Lê a resposta de SearchAvailabilityQuery do avislac.com: [{categoria, tipo, diaria, total, dias, promo, detalhe, motorista_incluso}].
    Usa SEMPRE a tarifa do Seguro Essencial (fareTemplate 'LDW'; o Seguro Completo é 'LIS'). Só USD; esgotado ou sem preço = fora."""
    resp = (((j or {}).get("objectResponse") or {}).get("search") or {}).get("availabilityResponse") or {}
    dias = (resp.get("itineraryDate") or {}).get("rentalDuration")
    out = []
    for v in resp.get("vehicles") or []:
        vi = v.get("vehicleInfo") or {}
        if vi.get("isSoldOut"):
            continue
        tarifa = next((f for f in v.get("fareGroup") or [] if (f.get("feature") or {}).get("fareTemplate") == "LDW"), None)
        if not tarifa or tarifa.get("transactionCurrency") != "USD":
            continue
        preco = tarifa.get("price") or {}
        total, diaria = preco.get("total") or 0, preco.get("daily") or 0
        cat = ((vi.get("vehicleType") or {}).get("class") or {}).get("name", "").strip()
        car = vi.get("characteristics") or {}
        if cat and total > 0 and diaria > 0 and dias:
            out.append(dict(categoria=cat, tipo=f"{vi.get('name', '').strip()} ou similar, {car.get('passenger')} lugares",
                            diaria=diaria, total=total, dias=dias, promo=bool(preco.get("discountPercentage")),
                            detalhe=tarifa.get("detailUrl"), motorista_incluso=bool((tarifa.get("inclusionCodes") or {}).get("adf"))))
    return out


def parse_cadeirinha_avis(texto):
    """'ASSENTOS PARA CRIANÇAS ... USD 12.43 | dia' na página de detalhe -> 12.43 (None se não achar)."""
    m = re.search(r"ASSENTOS PARA CRIAN[ÇC]AS.*?USD\s*([\d.,]+)\s*\|\s*dia", texto.replace("\xa0", " "), re.S | re.I)
    return num(m.group(1)) if m else None


def _coleta_lac(nome, home, site, pickups, dias):
    """Cotação pública do avislac.com / budgetlac.com (MCO, 10:00, USD), Seguro Essencial. Extras: motorista adicional vem incluso na
    tarifa (0); a cadeirinha é lida na página de detalhe do primeiro carro da data (só leitura) e somada à parte, como nas outras fontes."""
    from playwright.sync_api import sync_playwright
    from urllib.parse import urlparse
    res = []
    with sync_playwright() as p:
        b = p.chromium.launch()
        ctx = b.new_context(user_agent=UA, **BR)
        ctx.add_cookies([{"name": "currency", "value": "USD", "domain": urlparse(home).hostname, "path": "/"}])
        pg = ctx.new_page()
        for d in pickups:
            fim = d + timedelta(days=dias)
            agora = datetime.now(timezone.utc)
            pg.goto(home, wait_until="domcontentloaded", timeout=90000)
            pg.wait_for_timeout(3000)
            itens = parse_avis(pg.evaluate(_AVIS_JS, [d.isoformat(), fim.isoformat(), site]))
            extras = None
            if itens and itens[0]["detalhe"]:
                try:
                    pg.goto(itens[0]["detalhe"], wait_until="domcontentloaded", timeout=90000)
                    pg.wait_for_selector("text=ASSENTOS PARA CRIANÇAS", timeout=60000)
                    pg.wait_for_timeout(1500)
                    bebe = parse_cadeirinha_avis(pg.inner_text("body"))
                    if bebe is not None and itens[0]["motorista_incluso"]:
                        extras = {"motorista": (0.0, "uma_vez"), "bebe": (bebe, "dia"), "bebe_nome": "Assento para crianças"}
                except Exception as e:
                    print(f"  extras não coletados ({str(e)[:80]})")
            print(f"{nome} {d}: {len(itens)} categorias com preço; extras: {'lidos' if extras else 'NÃO lidos'}")
            for it in itens:
                res.append(dict(it, retirada=d, devolucao=fim, coletado_em=agora, url=home, extras=extras))
            time.sleep(PAUSA)
        b.close()
    return res


def coleta_avis(pickups, dias):
    return _coleta_lac("Avis", AVIS_HOME, AVIS_SITE, pickups, dias)


def coleta_budget(pickups, dias):
    return _coleta_lac("Budget", BUDGET_HOME, BUDGET_SITE, pickups, dias)


# Hertz, Thrifty e Dollar (Hertz Group América Latina: lac.hertz.com, lac.thrifty.com, lac.dollar.com) usam a mesma plataforma do
# avislac.com: mesma chamada de busca (_AVIS_JS), em USD e como cliente do Brasil (country BR). Diferenças: cada carro traz a
# tarifa só do carro (sem seguros) com o preço SEM taxas separado (basePriceWithoutTaxes / totalTax) e uma tarifa pacote (seguros,
# motorista adicional e taxas inclusos), que ignoramos. O código ACRISS vem no fim do link de detalhe (".../ZT/MVAR").
# Motorista adicional: lido na página de detalhe (USD por dia). Cadeirinha: o site não oferece online (fica sem preço).
# lac.hertz.com fica de fora: só vende pacote com seguro e taxas embutidos (sem tarifa só do carro), não dá para tirar as taxas.
HLAC = {
    "thrifty": ("Thrifty", "https://lac.thrifty.com/pt/", "35adb5c7-47ce-6899-af32-b08d7c2fe45b"),
    "dollar": ("Dollar", "https://lac.dollar.com/pt/", "0b9c2479-24c3-9856-c8a5-05d9e8c59efe"),
}


def parse_hertzlac(j):
    """SearchAvailabilityQuery do Hertz Group LAC -> [{categoria, normalizada, total, diaria, dias, promo, tipo, detalhe}].
    Tarifa sem seguro (sem códigos cdw/lis), preço sem taxas; pareamento pelo modelo (categoria_por_modelo); só USD."""
    resp = (((j or {}).get("objectResponse") or {}).get("search") or {}).get("availabilityResponse") or {}
    dias = (resp.get("itineraryDate") or {}).get("rentalDuration")
    out = []
    for v in resp.get("vehicles") or []:
        vi = v.get("vehicleInfo") or {}
        if vi.get("isSoldOut") or not dias:
            continue
        so_carro = [f for f in v.get("fareGroup") or [] if f.get("transactionCurrency") == "USD"
                    and not any(k.lower().startswith(("cdw", "lis", "ldw")) for k in (f.get("inclusionCodes") or {}))]
        if not so_carro:
            continue
        f = min(so_carro, key=lambda x: (x.get("price") or {}).get("basePriceWithoutTaxes") or 1e9)
        preco = f.get("price") or {}
        total = preco.get("basePriceWithoutTaxes") or 0
        if total <= 0:
            continue
        nome = (vi.get("name") or "").strip()
        acriss = ((f.get("detailUrl") or "").rstrip("/").split("/")[-1] or "").upper()
        classe = ((vi.get("vehicleType") or {}).get("class") or {}).get("name", "").strip()
        seats = (vi.get("characteristics") or {}).get("passenger")
        norm = categoria_por_modelo({"car_name": nome, "seats": seats, "acriss": acriss, "car_class": classe})
        out.append(dict(categoria=f"{nome} ({acriss})", normalizada=norm, total=round(total, 2), diaria=round(total / dias, 2),
                        dias=dias, promo=bool(preco.get("discountPercentage")), detalhe=f.get("detailUrl"),
                        tipo=f"{nome} ou similar, {seats} lugares; taxas à parte: US$ {preco.get('totalTax') or 0:.2f}"))
    # Uma oferta por categoria nossa (a mais barata); as sem par ficam (sem normalizada), uma por modelo.
    melhor = {}
    for x in out:
        k = x["normalizada"] or x["categoria"]
        if k not in melhor or x["total"] < melhor[k]["total"]:
            melhor[k] = x
    return list(melhor.values())


def parse_motorista_hlac(texto):
    """'Motorista adicional ... USD 7.91 | DIA' na página de detalhe -> 7.91 (None se não achar)."""
    m = re.search(r"Motorista adicional.*?USD\s*([\d.,]+)\s*\|\s*DIA", texto.replace("\xa0", " "), re.S | re.I)
    return num(m.group(1)) if m else None


def _coleta_hlac(chave, pickups, dias):
    from playwright.sync_api import sync_playwright
    from urllib.parse import urlparse
    nome, home, site = HLAC[chave]
    res = []
    with sync_playwright() as p:
        b = p.chromium.launch()
        ctx = b.new_context(user_agent=UA, **BR)
        ctx.add_cookies([{"name": "currency", "value": "USD", "domain": urlparse(home).hostname, "path": "/"}])
        pg = ctx.new_page()
        for d in pickups:
            fim = d + timedelta(days=dias)
            agora = datetime.now(timezone.utc)
            pg.goto(home, wait_until="domcontentloaded", timeout=90000)
            pg.wait_for_timeout(3000)
            itens = parse_hertzlac(pg.evaluate(_AVIS_JS, [d.isoformat(), fim.isoformat(), site]))
            motorista = None
            if itens and itens[0]["detalhe"]:
                try:
                    pg.goto(itens[0]["detalhe"], wait_until="domcontentloaded", timeout=90000)
                    pg.wait_for_selector("text=Motorista adicional", timeout=60000)
                    pg.wait_for_timeout(1500)
                    motorista = parse_motorista_hlac(pg.inner_text("body"))
                except Exception as e:
                    print(f"  motorista adicional não lido ({str(e)[:80]})")
            obs = (f"motorista adicional US$ {motorista:.2f}/dia (lido no site)" if motorista is not None
                   else "motorista adicional não lido") + "; cadeirinha não oferecida online (não somada)"
            # Decisão do usuário (2026-11-22): soma só o motorista; cadeirinha entra como 0 e "não informada" (não é grátis).
            extras = ({"motorista": (motorista, "dia"), "bebe": (0.0, "dia"), "bebe_nome": "cadeirinha não informada"}
                      if motorista is not None else None)
            print(f"{nome} {d}: {len(itens)} categorias com preço; {obs}")
            for it in itens:
                res.append(dict(it, tipo=f"{it['tipo']}; {obs}", retirada=d, devolucao=fim, coletado_em=agora, url=home, extras=extras))
            time.sleep(PAUSA)
        b.close()
    return res


def coleta_thrifty(pickups, dias):
    return _coleta_hlac("thrifty", pickups, dias)


def coleta_dollar(pickups, dias):
    return _coleta_hlac("dollar", pickups, dias)


NATIONAL_HOME = "https://www.nationalcar.com/pt/pagina-inicial.html"
NATIONAL_API = "https://prd-east.webapi.nationalcar.com/gma-national"
NATIONAL_MCO = "1019103"  # Orlando International Airport (MCO), agência MCOT01
NATIONAL_LOCAL = "Orlando (Aeroporto MCO)"
_NATIONAL_JS = """async ([api, loc, ini, fim, brand, pagina]) => {
  const h = {"content-type": "application/json", accept: "application/json, text/plain, */*", brand: brand, channel: "WEB",
             locale: "pt_BR", domain_country_of_residence: "BR", page_type: "home", request_origin_page: pagina};
  const r = await fetch(api + "/reservations/initiate", {method: "POST", credentials: "include", headers: h, body: JSON.stringify({
    pickup_location_id: loc, return_location_id: loc, pickup_time: ini + "T10:00", return_time: fim + "T10:00", renter_age: 25,
    one_way_rental: false, car_class_code: null, contract_details: null, iata_number: null, show_product_code: false,
    ignore_contract_from_profile: false, requireUnauth: false, show_redemption_rate_to_client: true})});
  if (!r.ok) throw new Error("initiate " + r.status + " " + (await r.text()).slice(0, 200));
  return await (await fetch(api + "/session/current?clean=false", {credentials: "include", headers: h})).json();
}"""


def parse_national(j):
    """Lê session/current do nationalcar.com após reservations/initiate: [{categoria, tipo, diaria, total, total_com_taxas, promo}].
    total = soma das tarifas (unit_amount_payment x quantidade), SEM taxas; o "Est. Total" do site (com taxas) vai só na nota. Só USD."""
    out = []
    for c in (((j or {}).get("gbo") or {}).get("reservation") or {}).get("car_classes") or []:
        if not str(c.get("status", "")).startswith("AVAILABLE"):
            continue
        ch = ((c.get("charges") or {}).get("PAYLATER")) or {}
        rates = ch.get("rates") or []
        if not rates or any((r.get("unit_amount_payment") or {}).get("code") != "USD" for r in rates):
            continue
        total = round(sum(float(r["unit_amount_payment"]["amount"]) * float(r.get("unit_rate_type_quantity") or 1) for r in rates), 2)
        cat = (c.get("name") or "").strip()
        if cat and total > 0:
            out.append(dict(categoria=cat, total=total, promo=False,
                            total_com_taxas=float((ch.get("total_price_payment") or {}).get("amount") or 0) or None,
                            tipo=f"{(c.get('make_model_or_similar_text') or '').strip()} ou similar, {c.get('people_capacity')} lugares"))
    return out


def _coleta_ehi(nome, brand, home, api, loc, pickups, dias, minivans=("Minivan 7 passageiros", "Minivan 8 passageiros")):
    """Cotação pública da National / Alamo / Enterprise (Enterprise Holdings, mesma plataforma; versão em português, como convidado, sem login):
    MCO, 10:00, 25+ anos, pagar na retirada. Chama a mesma API que o formulário da página usa, de dentro da página.
    Extras não coletados (exigem escolher um carro)."""
    from urllib.parse import urlparse
    from playwright.sync_api import sync_playwright
    res = []
    with sync_playwright() as p:
        b = p.chromium.launch()

        def nova_sessao():  # contexto novo = cookies limpos (a sessão passa a falhar depois de ~12 consultas)
            pg = b.new_context(user_agent=UA, **BR).new_page()
            pg.goto(home, wait_until="domcontentloaded", timeout=90000)
            pg.wait_for_timeout(5000)
            return pg
        pg = nova_sessao()
        falhas = []
        for d in pickups:
            fim = d + timedelta(days=dias)
            agora = datetime.now(timezone.utc)
            itens = None
            for tentativa in range(3):  # "Failed to fetch" esporádico: recarrega a página e tenta de novo
                try:
                    itens = parse_national(pg.evaluate(_NATIONAL_JS, [api, loc, d.isoformat(), fim.isoformat(), brand, urlparse(home).path]))
                    break
                except Exception as e:
                    print(f"  {nome} {d}: tentativa {tentativa + 1} falhou ({str(e).splitlines()[0][:120]})")
                    pg.wait_for_timeout(15000 * (tentativa + 1))
                    try:
                        pg.context.close()
                        pg = nova_sessao()
                    except Exception:
                        pass
            if itens is None:  # pula só esta data; as outras continuam e são gravadas
                falhas.append(d)
                continue
            # "Minivan" = média da 7 e da 8 passageiros (pareada com a nossa minivan); só com as duas na data
            mv = sorted((it for it in itens if it["categoria"] in minivans), key=lambda it: minivans.index(it["categoria"]))
            if len(mv) == 2:
                tot = round((mv[0]["total"] + mv[1]["total"]) / 2, 2)
                tx = [x["total_com_taxas"] for x in mv if x["total_com_taxas"]]
                itens.append(dict(categoria="Minivan", total=tot, promo=False, total_com_taxas=round(sum(tx) / 2, 2) if len(tx) == 2 else None,
                                  tipo=f"média de Minivan 7 passageiros (USD {mv[0]['total']:.2f}) e 8 passageiros (USD {mv[1]['total']:.2f})"))
            print(f"{nome} {d}: {len(itens)} categorias com preço; minivan média: {'sim' if len(mv) == 2 else 'NÃO (falta 7 ou 8)'}")
            for it in itens:
                if it["total_com_taxas"]:
                    it["tipo"] += f"; total estimado com taxas USD {it['total_com_taxas']:.2f}"
                res.append(dict(it, diaria=round(it["total"] / dias, 2), dias=dias, retirada=d, devolucao=fim, coletado_em=agora,
                                url=home, extras=None))
            time.sleep(PAUSA)
        b.close()
    if falhas:
        print(f"{nome}: datas sem coleta após 3 tentativas: {', '.join(map(str, falhas))}")
        if len(falhas) > len(pickups) / 2:
            raise RuntimeError(f"{len(falhas)} de {len(pickups)} datas falharam")
    return res


ALAMO_HOME = "https://www.alamo.com/pt/pagina-inicial.html"
ALAMO_API = "https://prd-east.webapi.alamo.com/gma-alamo"
ALAMO_MCO = "1018612"  # Aeroporto Internacional de Orlando (MCO)


def coleta_national(pickups, dias):
    return _coleta_ehi("National", "NATIONAL", NATIONAL_HOME, NATIONAL_API, NATIONAL_MCO, pickups, dias)


def coleta_alamo(pickups, dias):
    return _coleta_ehi("Alamo", "ALAMO", ALAMO_HOME, ALAMO_API, ALAMO_MCO, pickups, dias)


ENTERPRISE_HOME = "https://www.enterprise.com/pt/home.html"
ENTERPRISE_API = "https://prd-west.webapi.enterprise.com/enterprise-ewt"  # gateway próprio (não é o gma- da National/Alamo)
ENTERPRISE_MCO = "1018631"  # Orlando International Airport (MCO), agência MCOT61


def coleta_enterprise(pickups, dias):
    return _coleta_ehi("Enterprise", "ENTERPRISE", ENTERPRISE_HOME, ENTERPRISE_API, ENTERPRISE_MCO, pickups, dias,
                       minivans=("Monovolume para 7 passageiros", "Monovolume para 8 passageiros"))


DC_ACTOR = "scrapercompany~car-rental-prices-scraper"  # Apify: robô do DiscoverCars (pago por busca, ~US$ 0,015)
DC_URL = "https://www.discovercars.com/"
DC_LOCAL = "Orlando (Aeroporto MCO)"
DC_MAPA = "DiscoverCars"  # pareamento pelo modelo (categoria_por_modelo); o mapa_categorias.json não tem esta chave
# Locadoras do DiscoverCars gravadas (nome no site -> nome do concorrente). Alamo, National e Enterprise ficam de fora: já vêm
# direto dos sites delas. Avis e Budget levam o sufixo porque a coleta direta delas usa outra base (Seguro Essencial).
# Thrifty e Dollar saíram (2026-11-22): vêm direto dos sites LAC delas, sem taxas.
DC_LOCADORAS = {"Hertz": "Hertz", "SIXT": "Sixt", "Europcar": "Europcar",
                "Avis": "Avis (DiscoverCars)", "Budget": "Budget (DiscoverCars)"}


def _apify_token():
    import os
    if not os.environ.get("APIFY_TOKEN"):
        from hq import carregar_env
        carregar_env()
        carregar_env(str(Path(__file__).resolve().parents[2] / ".env.local"))
    # O segredo do GitHub veio com espaço/quebra de linha: "Invalid header value" derrubava o DiscoverCars.
    t = (os.environ.get("APIFY_TOKEN") or "").strip().strip('"').strip()
    if not t:
        raise RuntimeError("APIFY_TOKEN não definido (.env.local ou segredo do GitHub)")
    return t


_MINIVAN = re.compile(r"pacifica|caravan|voyager|carnival|odyssey|sienna|minivan|mini van", re.I)


def categoria_por_modelo(o):
    """Pareamento definido pelo usuário (2026-11-17): pelo MODELO do carro, igual à nossa frota; nada parecido = None."""
    nome, seats = (o.get("car_name") or ""), int(o.get("seats") or 0)
    acriss, classe = (o.get("acriss") or "").upper(), (o.get("car_class") or "")
    if re.search(r"sorento|highlander|palisade|traverse|acadia", nome, re.I):
        return "Fullsize Suv"
    if re.search(r"corolla", nome, re.I):
        return "Midsize Sedan"
    if re.search(r"sportage|tucson|rav ?4", nome, re.I):
        return "Midsize Suv"
    if re.search(r"escalade", nome, re.I):
        return "Luxury"
    if re.search(r"yukon xl", nome, re.I):
        return "SUV Executive 8 Seats"
    if re.search(r"suburban", nome, re.I):
        return "SUV Executive 7 Seats" if seats == 7 else "SUV Executive 8 Seats"
    # Só van de 12 lugares (a nossa é a Transit de 12); vans de 15 lugares ficam sem par (pedido do usuário, 2026-11-22).
    if seats <= 12 and (re.search(r"transit", nome, re.I) or (seats == 12 and re.search(r"van", classe + " " + nome, re.I))):
        return "Van 12 Seats"
    if acriss.startswith("MV") or _MINIVAN.search(nome) or _MINIVAN.search(classe):
        return "Mini Van 8 Seats"  # minivan de 7 ou 8 lugares
    return None


def parse_discovercars(item, locadoras=DC_LOCADORAS):
    """Uma busca do robô (um item do dataset) -> [{concorrente, categoria, normalizada, total, diaria, dias, tipo}].
    Ofertas pareadas pelo modelo (categoria_por_modelo): a mais barata de cada locadora em cada categoria nossa, com
    categoria = "Toyota Corolla (ICAR)". O resto: a mais barata por código ACRISS ("ICAR - Intermediate"), sem par."""
    dias = int(item.get("days") or 0)
    melhor = {}
    for o in item.get("offers") or []:
        conc = locadoras.get((o.get("supplier") or "").strip())
        acriss = (o.get("acriss") or "").strip().upper()
        total = float(o.get("total") or 0)
        if not conc or not acriss or total <= 0 or (o.get("currency") or "USD") != "USD" or dias <= 0:
            continue
        nome = (o.get("car_name") or "").strip()
        norm = categoria_por_modelo(o)
        cat = f"{nome} ({acriss})" if norm else f"{acriss} - {(o.get('car_class') or '').strip()}".rstrip(" -")
        chave = (conc, "=" + norm) if norm else (conc, cat)
        if chave not in melhor or total < melhor[chave]["total"]:
            melhor[chave] = dict(
                concorrente=conc, categoria=cat, normalizada=norm, total=round(total, 2), diaria=round(total / dias, 2), dias=dias,
                promo=False, tipo=f"{nome} ou similar, {o.get('seats')} lugares; pagamento: {o.get('payment') or 'n/d'}; "
                                  f"km {o.get('mileage') or 'n/d'}")
    return list(melhor.values())


def coleta_discovercars(pickups, dias):
    """Cotações do DiscoverCars via robô da Apify (uma execução com todas as datas): MCO, 10:00, 30 anos, residente no Brasil, USD.
    Preço = total que o DiscoverCars mostra (taxas não separadas; sem seguro do balcão nem extras)."""
    import urllib.request
    tok = _apify_token()
    api = "https://api.apify.com/v2"

    def req(metodo, url, corpo=None):
        r = urllib.request.Request(url, method=metodo, data=json.dumps(corpo).encode() if corpo is not None else None,
                                   headers={"Authorization": f"Bearer {tok}", "Content-Type": "application/json"})
        with urllib.request.urlopen(r, timeout=120) as resp:
            return json.loads(resp.read())

    # O robô sempre faz a busca do topo (com datas padrão, se faltarem): a 1ª data vai no topo e as demais em customRequests.
    entrada = {"mode": "discovercars", "locations": ["MCO"], "pickupDate": f"{pickups[0]}", "pickupTime": "10:00",
               "dropoffDate": f"{pickups[0] + timedelta(days=dias)}", "dropoffTime": "10:00", "currency": "USD", "driver_age": 30,
               "residence_country": "BR", "limit": 1000, "maxConcurrency": 4, "includeErrors": True,
               "customRequests": [{"location": "MCO", "pickup": f"{d}T10:00", "dropoff": f"{d + timedelta(days=dias)}T10:00"}
                                  for d in pickups[1:]]}
    run = req("POST", f"{api}/acts/{DC_ACTOR}/runs", entrada)["data"]
    for _ in range(180):  # até 30 min
        if run["status"] not in ("READY", "RUNNING"):
            break
        time.sleep(10)
        run = req("GET", f"{api}/actor-runs/{run['id']}")["data"]
    if run["status"] != "SUCCEEDED":
        raise RuntimeError(f"execução na Apify terminou como {run['status']}")
    itens = req("GET", f"{api}/datasets/{run['defaultDatasetId']}/items?clean=true&format=json")
    agora = datetime.now(timezone.utc)
    res = []
    for it in itens:
        ini = date.fromisoformat(((it.get("input") or {}).get("pickup") or "")[:10] or "1900-01-01")
        if ini.year == 1900 or not it.get("offers"):
            print(f"DiscoverCars: busca sem ofertas ({(it.get('input') or {}).get('pickup')}): {it.get('error') or 'vazia'}")
            continue
        linhas = parse_discovercars(it)
        print(f"DiscoverCars {ini}: {len(it['offers'])} ofertas, {len(linhas)} locadora x categoria gravadas")
        for x in linhas:
            res.append(dict(x, retirada=ini, devolucao=ini + timedelta(days=x["dias"]), coletado_em=agora, url=DC_URL, extras=None))
    print(f"DiscoverCars: custo da execução US$ {run.get('usageTotalUsd') or 0:.3f}")
    return res


NOSSO_NOME = "Orlando Rent Car"
NOSSO_HQ_STEP1 = ("https://orlando-rent-car.us5.hqrentals.app/public/car-rental/reservations/step1"
                  "?new=1&brand=7sx9apj6-gfxi-hiaf-6lva-d6ergrybvo6p&forced_locale=pt")
NOSSO_FORMULARIO = "https://orlandorentcar.com/reservations/"
_ROTULOS_NOSSO = re.compile(r"^(\d+|Datas|Veículos|Características|Cliente|Confirme|Pagamentos|Classe de Veículo Disponível|Ultimas Unidades|Excl\..*)$", re.I)


def parse_nosso(texto):
    """Lê o passo 'Veículos' do NOSSO site (motor HQ): [{categoria, diaria, total, dias, disponivel}].
    Cada categoria termina em 'Alugar este Veículo' (disponível) ou 'Não disponível - Contate-nos'; sem preço = fora."""
    out = []
    partes = re.split(r"(Alugar este Veículo|Não disponível - Contate-nos)", texto.replace("\xa0", " "))
    for i in range(0, len(partes) - 1, 2):
        bloco, fim = partes[i], partes[i + 1]
        m_dia = re.search(r"\$\s?([\d.,]+)\s*/\s*dia", bloco)
        m_tot = re.search(r"\$\s?([\d.,]+)\s*total para\s*(\d+)\s*Dias", bloco)
        if not (m_dia and m_tot):
            continue
        linhas = [ln.strip() for ln in bloco[: m_dia.start()].splitlines() if ln.strip()]
        nome = next((ln for ln in linhas if not _ROTULOS_NOSSO.match(ln)), "")
        diaria, total, dias = num(m_dia.group(1)), num(m_tot.group(1)), int(m_tot.group(2))
        if nome and diaria > 0 and total > 0:
            out.append(dict(categoria=nome, diaria=diaria, total=total, dias=dias, disponivel=fim.startswith("Alugar")))
    return out


def _clica_dia(fr, pg, campo, d):
    """O seletor de datas do motor só aceita clique: abre o calendário, vai ao mês da data e clica no dia."""
    fr.click(f"#{campo}")
    pg.wait_for_timeout(500)
    for _ in range(24):
        cab = fr.locator(".datepicker-dropdown .datepicker-days th.datepicker-switch").first.inner_text().strip().lower()
        atual = _mes_ano(cab)
        if atual == (d.year, d.month):
            break
        fr.locator(".datepicker-dropdown .datepicker-days th.next" if atual < (d.year, d.month) else ".datepicker-dropdown .datepicker-days th.prev").first.click()
        pg.wait_for_timeout(250)
    fr.locator(".datepicker-dropdown td.day:not(.old):not(.new):not(.disabled)").filter(has_text=re.compile(rf"^{d.day}$")).first.click()
    pg.wait_for_timeout(400)


_MESES = {"janeiro": 1, "fevereiro": 2, "março": 3, "abril": 4, "maio": 5, "junho": 6, "julho": 7, "agosto": 8, "setembro": 9,
          "outubro": 10, "novembro": 11, "dezembro": 12, "january": 1, "february": 2, "march": 3, "april": 4, "may": 5, "june": 6,
          "july": 7, "august": 8, "september": 9, "october": 10, "november": 11, "december": 12}


def _mes_ano(cab):
    """'novembro 2026' / 'November 2026' -> (2026, 11)."""
    nome, ano = cab.rsplit(" ", 1)
    return int(ano), _MESES[nome.strip()]


def coleta_nosso(pickups, dias):
    """Cotação do nosso próprio site (MCO, 10:00) para cada retirada: mesma base dos concorrentes (diária e total, sem taxas e seguros)."""
    from playwright.sync_api import sync_playwright
    res = []
    with sync_playwright() as p:
        b = p.chromium.launch()
        pg = b.new_page(user_agent=UA, **BR)
        for d in pickups:
            fim = d + timedelta(days=dias)
            agora = datetime.now(timezone.utc)
            itens, f2, extras = [], None, None
            for tentativa in range(2):  # o formulário às vezes não carrega: tenta de novo e, falhando, pula só esta data
                try:
                    # direto no motor do HQ: a página do WordPress às vezes nem carrega o iframe nos IPs do GitHub
                    pg.goto(NOSSO_HQ_STEP1, wait_until="networkidle", timeout=90000)
                    pg.wait_for_selector("#pick_up_date", timeout=40000)
                    fr = pg.main_frame
                    _clica_dia(fr, pg, "pick_up_date", d)
                    _clica_dia(fr, pg, "return_date", fim)
                    for campo in ("pick_up_time", "return_time"):
                        fr.fill(f"#{campo}", "10:00 AM")
                        fr.press(f"#{campo}", "Tab")
                    fr.click("button[type=submit]:has-text('Próximo Passo')")
                    pg.wait_for_load_state("networkidle", timeout=60000)
                    pg.wait_for_timeout(8000)
                    texto, f2 = "", None
                    for f in pg.frames:
                        if "reservations/step2" in f.url:
                            texto, f2 = f.inner_text("body"), f
                    itens = parse_nosso(texto)
                    extras = _extras_apos_escolher(pg, f2, "Alugar este Veículo") if itens and f2 else None
                    break
                except Exception as e:
                    print(f"  {d}: tentativa {tentativa + 1} falhou ({type(e).__name__} {str(e)[:200]})")
            else:
                continue
            print(f"Nosso site {d}: {len(itens)} categorias com preço; extras: {'lidos' if extras else 'NÃO lidos'}")
            for it in itens:
                res.append(dict(it, retirada=d, devolucao=fim, coletado_em=agora, extras=extras))
            time.sleep(PAUSA)
        b.close()
    return res


def datas_faltantes(ini, fim, cobertas):
    """Retiradas diárias de `ini` a `fim` (inclusive) que ainda não têm cotação em our_rate_snapshots (`cobertas` = conjunto de datas)."""
    return [d for d in (ini + timedelta(days=i) for i in range((fim - ini).days + 1)) if d not in cobertas]


def datas_sem_tarifa(chamar, ini, semanas):
    """Datas de `ini` até o dia anterior ao primeiro dia programado do HQ (ou `semanas` à frente, sem HQ) sem nenhuma tarifa gravada."""
    hq = chamar("GET", "our_rate_snapshots?select=pickup_date&source=eq.hq_rate_calendar&order=pickup_date.asc&limit=1")
    fim = date.fromisoformat(hq[0]["pickup_date"]) - timedelta(days=1) if hq else ini + timedelta(days=7 * semanas)
    cobertas, pos = set(), 0
    while True:
        pag = chamar("GET", f"our_rate_snapshots?select=pickup_date&source=neq.hq_temporada&pickup_date=gte.{ini}&pickup_date=lte.{fim}&order=pickup_date.asc&limit=1000&offset={pos}") or []
        cobertas |= {date.fromisoformat(r["pickup_date"]) for r in pag}
        if len(pag) < 1000:
            break
        pos += 1000
    return datas_faltantes(ini, fim, cobertas)


def linhas_nossas(itens, mapa):
    """Linhas de our_rate_snapshots: diária média da cotação de N diárias a partir da retirada (categoria sem mapa fica de fora)."""
    rows, sem_mapa = [], set()
    for it in itens:
        cat = mapa.get(it["categoria"])
        if not cat:
            sem_mapa.add(it["categoria"])
            continue
        rows.append(dict(pickup_date=it["retirada"].isoformat(), category=cat, daily_rate=round(it["total"] / it["dias"], 2),
                         season=f"cotação do site, {it['dias']} diárias; {nota_extras(it)}", currency="USD", source="site_cotacao",
                         collected_at=it["coletado_em"].isoformat()))
    return rows, sorted(sem_mapa)


def linhas_banco(itens, mapa, concorrente, local, notas, protecoes):
    """Converte coletas em linhas de competitor_price_snapshots (equivalência 'parcial'; categoria não mapeada fica sem normalizada)."""
    rows = []
    for it in itens:
        extra = [notas, nota_extras(it)]
        if it.get("tipo"):
            extra.append(it["tipo"])
        if it["promo"]:
            extra.append("preço promocional")
        rows.append(dict(
            _concorrente=concorrente, source="coleta automática (motor de reservas público)", source_url=it["url"], location=local,
            source_category=it["categoria"], normalized_category=it.get("normalizada") or mapa.get(it["categoria"]),
            collected_at=it["coletado_em"].isoformat(), pickup_at=f"{it['retirada']}T10:00:00", return_at=f"{it['devolucao']}T10:00:00",
            total_price=it["total"], daily_price=it["diaria"], currency="USD", taxes_included=bool(it.get("taxas_incluidas")),
            protections=protecoes, mileage=None, cancellation_policy=None, payment_conditions=None,
            available=True, equivalence="parcial", equivalence_notes="; ".join(extra)))
    return rows


FONTES = {
    "up": ("UP Rent a Car", coleta_up, UP_LOCAL, "Preço sem taxas e seguros; franquia de km não informada", "não incluídas (preço exclui taxas e seguros)"),
    "ally": ("Allycar", coleta_ally, ALLY_LOCAL, "Preço sem taxas; proteções e franquia de km não informadas", "não informadas (preço exclui taxas)"),
    "florida": ("Florida Rental Car", coleta_florida, FLORIDA_LOCAL,
                "Sem seguros; km livre; motorista adicional não listado (0)",
                "não incluídas (preço exclui seguros)"),
    "avis": ("Avis", coleta_avis, AVIS_LOCAL,
             "Seguro Essencial (avislac.com, USD); taxas não separadas: a API informa totalTax 0; km livre; motorista adicional incluso (0)",
             "Seguro Essencial: proteção do carro (CDW/LDW) e contra roubo (TP) incluídas"),
    "budget": ("Budget", coleta_budget, BUDGET_LOCAL,
               "Seguro Essencial (budgetlac.com, USD); taxas não separadas: a API informa totalTax 0; km livre; motorista adicional incluso (0)",
               "Seguro Essencial: proteção do carro (CDW/LDW) e contra roubo (TP) incluídas"),
    "national": ("National", coleta_national, NATIONAL_LOCAL,
                 "Tarifa base sem taxas (nationalcar.com/pt, USD, residente no Brasil, pagar na retirada, convidado, 25+); km livre",
                 "não incluídas (tarifa sem proteções)"),
    "alamo": ("Alamo", coleta_alamo, NATIONAL_LOCAL,
              "Tarifa base sem taxas (alamo.com/pt, USD, residente no Brasil, pagar na retirada, convidado, 25+); km livre",
              "não incluídas (tarifa sem proteções)"),
    "enterprise": ("Enterprise", coleta_enterprise, NATIONAL_LOCAL,
                   "Tarifa base sem taxas (enterprise.com/pt, USD, residente no Brasil, pagar na retirada, convidado, 25+); km livre",
                   "não incluídas (tarifa sem proteções)"),
    "thrifty": ("Thrifty", coleta_thrifty, "Orlando (Aeroporto MCO)", "Preço sem taxas e sem seguros (lac.thrifty.com, USD, cliente do Brasil, tarifa só do carro); km livre", "não incluídas (tarifa sem proteções)"),
    "dollar": ("Dollar", coleta_dollar, "Orlando (Aeroporto MCO)", "Preço sem taxas e sem seguros (lac.dollar.com, USD, cliente do Brasil, tarifa só do carro); km livre", "não incluídas (tarifa sem proteções)"),
    # Uma fonte, várias locadoras: cada item traz o próprio "concorrente"; o mapa é o de DC_MAPA (por código ACRISS).
    "discovercars": (DC_MAPA, coleta_discovercars, DC_LOCAL,
                     "Preço total exibido no DiscoverCars (via Apify, USD, residente no Brasil, 30 anos); taxas não separadas; "
                     "sem seguro do balcão nem extras; oferta mais barata da locadora no código ACRISS",
                     "não informadas (seguro do balcão não incluído)"),
}


if __name__ == "__main__":
    a = sys.argv[1:]
    if not a or a[0] not in (*FONTES, "nosso", "todos"):
        raise SystemExit(__doc__)
    dias = int(a[a.index("--dias") + 1]) if "--dias" in a else 7
    if "--retirada" in a and "--devolucao" in a:
        # Período exato pedido na tela (ex.: retirada 13/01, devolução 17/01): uma cotação só, com as diárias desse período.
        ret, dev = (date.fromisoformat(a[a.index(f) + 1]) for f in ("--retirada", "--devolucao"))
        if dev <= ret:
            raise SystemExit("--devolucao deve ser depois de --retirada")
        pickups, dias = [ret], (dev - ret).days
    elif "--datas" in a:
        pickups = [date.fromisoformat(x) for x in a[a.index("--datas") + 1].split(",")]
    elif "--sem-tarifa" in a:
        pickups = None  # calculado abaixo, depois de carregar as credenciais
    else:
        # Padrão: a partir de hoje + 3 dias (os sites exigem ~48 h de antecedência), semanal, 18 semanas (~4 meses à frente).
        ini = date.fromisoformat(a[a.index("--inicio") + 1]) if "--inicio" in a else date.today() + timedelta(days=3)
        semanas = int(a[a.index("--semanas") + 1]) if "--semanas" in a else 18
        pickups = [ini + timedelta(days=7 * i) for i in range(semanas)]
    todos_mapas = json.loads(MAPA.read_text()) if MAPA.exists() else {}
    gravar = "--gravar" in a
    if gravar or "--sem-tarifa" in a:
        from hq import carregar_env
        from concorrencia import chamar
        carregar_env()
    if pickups is None:
        # Datas que o HQ não cobre (o calendário diário dele começa mais tarde) e que o nosso site ainda não cotou.
        ini = date.fromisoformat(a[a.index("--inicio") + 1]) if "--inicio" in a else date.today() + timedelta(days=3)
        pickups = datas_sem_tarifa(chamar, ini, int(a[a.index("--semanas") + 1]) if "--semanas" in a else 26)
        print(f"Datas sem tarifa gravada: {len(pickups)} ({pickups[0]} a {pickups[-1]})" if pickups else "Nenhuma data sem tarifa.")
        if not pickups:
            raise SystemExit(0)
    erros = []
    if a[0] in ("nosso", "todos"):
        try:  # a nossa tarifa não derruba a coleta dos concorrentes (e vice-versa)
            itens = coleta_nosso(pickups, dias)
            rows, sem_mapa = linhas_nossas(itens, {k: v for k, v in todos_mapas.get(NOSSO_NOME, {}).items() if v})
            print(f"{NOSSO_NOME}: {len(rows)} linhas; sem mapa (ignoradas): {sem_mapa}")
            for r in rows[:6]:
                print(f"  {r['pickup_date']} {r['category']}: {r['daily_rate']}/dia")
            if gravar and rows:
                for i in range(0, len(rows), 500):
                    chamar("POST", "our_rate_snapshots", rows[i:i + 500], {"Prefer": "return=minimal"})
                print(f"{NOSSO_NOME}: gravadas {len(rows)} tarifas.")
            elif gravar:
                print(f"{NOSSO_NOME}: nada coletado, nada gravado.")
                erros.append(NOSSO_NOME)
        except Exception as e:
            print(f"{NOSSO_NOME}: falhou ({e})")
            erros.append(NOSSO_NOME)
    for chave in ([] if a[0] == "nosso" else FONTES if a[0] == "todos" else [a[0]]):
        nome, coleta, local, notas, protecoes = FONTES[chave]
        try:  # uma fonte que falhe não derruba as outras
            itens = coleta(pickups, dias)
        except Exception as e:
            print(f"{nome}: falhou ({e})")
            erros.append(nome)
            continue
        mapa = {k: v for k, v in todos_mapas.get(nome, {}).items() if v}
        rows = []
        for conc in dict.fromkeys(it.get("concorrente", nome) for it in itens):  # fontes de várias locadoras (DiscoverCars)
            rows += linhas_banco([it for it in itens if it.get("concorrente", nome) == conc], mapa, conc, local, notas, protecoes)
        sem_mapa = sorted({r["source_category"] for r in rows if not r["normalized_category"]})
        print(f"{nome}: {len(rows)} linhas; sem mapa (não entram na comparação): {sem_mapa}")
        for r in rows[:6]:
            print(f"  {r['_concorrente']} {r['pickup_at'][:10]} {r['source_category']}: {r['daily_price']}/dia, total {r['total_price']} -> {r['normalized_category']}")
        if not gravar:
            continue
        if not rows:
            print(f"{nome}: nada coletado, nada gravado.")
            erros.append(nome)
            continue
        ids = {c["name"]: c["id"] for c in chamar("GET", "competitors?select=id,name")}
        for conc in dict.fromkeys(r["_concorrente"] for r in rows):
            if conc not in ids:
                ids[conc] = chamar("POST", "competitors", {"name": conc, "kind": "direto"}, {"Prefer": "return=representation"})[0]["id"]
        novas = [{**{k: v for k, v in r.items() if k != "_concorrente"}, "competitor_id": ids[r["_concorrente"]]} for r in rows]
        for i in range(0, len(novas), 500):
            chamar("POST", "competitor_price_snapshots", novas[i:i + 500], {"Prefer": "return=minimal"})
        print(f"{nome}: gravadas {len(novas)} coletas.")
    if not gravar:
        print("Nada gravado (use --gravar).")
    if erros:
        raise SystemExit(f"Fontes com problema: {', '.join(erros)}")
