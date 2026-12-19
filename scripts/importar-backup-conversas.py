"""Importa o backup de mensagens do ClickMassa (CSVs messages-tenant-*.csv do zip) para crm_conversas,
no mesmo formato do webhook (payload.ticket.messages), para scripts/analisar-conversas.ts achar as objeções.
Só tickets com alguma fala do cliente. Não sobrescreve conversa que o webhook já gravou.
Vendedor: crm_primeira_resposta.seller_name quando o ticket está lá (o CSV não traz o vendedor).

Uso: python3 -I scripts/importar-backup-conversas.py <pasta-com-os-csv> [--dry-run]
Precisa de SUPABASE_URL (ou VITE_SUPABASE_URL) e SUPABASE_SERVICE_ROLE_KEY no ambiente.
"""
import collections, csv, glob, json, os, re, sys, urllib.request
from datetime import datetime

pasta, seco = sys.argv[1], "--dry-run" in sys.argv
URL = (os.environ.get("SUPABASE_URL") or os.environ["VITE_SUPABASE_URL"]).rstrip("/") + "/rest/v1/"
KEY = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
H = {"apikey": KEY, "Authorization": "Bearer " + KEY, "Content-Type": "application/json"}


def req(path, body=None, extra=None):
    r = urllib.request.Request(URL + path, method="POST" if body is not None else "GET",
                               data=None if body is None else json.dumps(body).encode(), headers={**H, **(extra or {})})
    with urllib.request.urlopen(r, timeout=120) as res:
        txt = res.read()
        return json.loads(txt) if txt else None


def iso(s):  # "2026-11-01 00:15:06.033+00" -> datetime UTC (o Python 3.9 não lê frações de 2 dígitos)
    return datetime.fromisoformat(s[:19].replace(" ", "T") + "+00:00")


csv.field_size_limit(10**9)
tickets = {}
for f in sorted(glob.glob(os.path.join(pasta, "messages-tenant-*.csv"))):
    for r in csv.DictReader(open(f, encoding="utf-8-sig")):
        t = tickets.setdefault(r["ticket_id"], {"number": r["number"], "msgs": []})
        t["msgs"].append({"body": r["body"], "fromMe": r["fromMe"] == "t",
                          "createdAt": iso(r["createdAt"]).isoformat(), "mediaType": r["mediaType"] or None})
tickets = {k: v for k, v in tickets.items() if any(not m["fromMe"] and m["body"].strip() for m in v["msgs"])}
print(f"{len(tickets)} tickets com fala do cliente")

vendedor, ini = {}, 0
while True:
    page = req(f"crm_primeira_resposta?select=ticket_id,seller_name&seller_name=not.is.null&order=ticket_id&offset={ini}&limit=1000")
    vendedor.update({str(p["ticket_id"]): p["seller_name"] for p in page})
    if len(page) < 1000: break
    ini += 1000
print(f"vendedor conhecido em {sum(1 for k in tickets if k in vendedor)} deles")

def assinatura(msgs):  # vendedor que mais assinou "*Nome*:" nas mensagens do atendimento
    nomes = collections.Counter(m.group(1).strip() for x in msgs if x["fromMe"]
                                for m in [re.match(r"^\*([^*\n]{1,40})\*:", x["body"])] if m)
    nomes.pop("Administrador", None)
    return nomes.most_common(1)[0][0] if nomes else None


linhas = []
for tid, t in tickets.items():
    t["msgs"].sort(key=lambda m: m["createdAt"])
    fim = iso(t["msgs"][-1]["createdAt"])
    linhas.append({"ticket_id": tid, "contact_id": None, "vendedor": vendedor.get(tid) or assinatura(t["msgs"]),
                   "recebido_em": fim.isoformat(),
                   "payload": {"fonte": "backup", "ticket": {"id": tid, "closedAt": int(fim.timestamp() * 1000),
                                                             "contact": {"number": t["number"]}, "messages": t["msgs"]}}})
print(f"vendedor achado em {sum(1 for l in linhas if l['vendedor'])}:", collections.Counter(l["vendedor"] for l in linhas).most_common(15))
if seco:
    sys.exit()

for i in range(0, len(linhas), 300):
    # ignore-duplicates: o que o webhook já gravou (com vendedor e canal) fica como está.
    req("crm_conversas?on_conflict=ticket_id", linhas[i:i + 300], {"Prefer": "resolution=ignore-duplicates,return=minimal"})
    print(f"{min(i + 300, len(linhas))}/{len(linhas)}", flush=True)
