import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import promocoes_aereas as pa  # noqa: E402

REF = datetime(2026, 11, 30, tzinfo=timezone.utc)


class TestPromocoes(unittest.TestCase):
    def test_periodo_com_anos(self):
        t = "Tem datas entre dezembro de 2026 e agosto de 2027, incluindo as férias de julho."
        self.assertEqual(pa.periodo_viagem(t, REF), ("2026-12-01", "2027-08-01"))

    def test_periodo_sem_ano_vira_futuro(self):
        self.assertEqual(pa.periodo_viagem("datas de março a junho.", REF), ("2027-03-01", "2027-06-01"))

    def test_preco_por_cidade(self):
        t = "Tampa a partir de R$ 2.669 ida e volta, Orlando a partir de R$ 3.469 e Miami a partir de R$ 3.487."
        self.assertEqual(pa.preco_cidade(t, "orlando", "dinheiro"), 3469)
        self.assertEqual(pa.preco_cidade(t, "miami", "dinheiro"), 3487)

    def test_milhas(self):
        t = "Trecho para Orlando a partir de 42 mil milhas LATAM + taxas"
        self.assertTrue(pa.eh_promocao_voo(t, ""))
        self.assertEqual(pa.tipo_preco(t), "milhas")
        self.assertEqual(pa.preco_min(t, "milhas"), 42000)

    def test_fora_hotel_e_sem_destino(self):
        self.assertFalse(pa.eh_promocao_voo("Hotéis do Universal Orlando com 5 pontos por real", ""))
        self.assertFalse(pa.eh_promocao_voo("Passagens para Lisboa a partir de R$ 3.000", ""))

    def test_key_da_materia(self):
        h = '<script>var promo = {"key":"abc123","active":true,"publication_type":"air_tickets","has_prices":true};</script>'
        self.assertEqual(pa.extrair_key(h), "abc123")
        self.assertIsNone(pa.extrair_key(h.replace('"active":true', '"active":false')))

    def test_datas_viram_ano(self):
        mes = {"year": 2026, "dates": [{"departure": "28/12", "arrival": "5/1", "stay": 8, "price": 3000,
                                         "airline_code": "LA"}]}
        r = pa.linhas_do_mes(mes, {"destino": "ORL"})[0]
        self.assertEqual((r["ida"], r["volta"]), ("2026-12-28", "2027-01-05"))

    def test_melhor_volta_por_ida(self):
        b = {"origem_code": "SAO", "destino": "ORL", "ida": "2027-02-28"}
        r = pa.melhor_por_ida([{**b, "preco": 4000, "estadia": 7}, {**b, "preco": 3443, "estadia": 8}])
        self.assertEqual(len(r), 1)
        self.assertEqual(r[0]["preco"], 3443)


if __name__ == "__main__":
    unittest.main()
