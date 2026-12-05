"""Yeşil Hat - soru kutusunun model sunucusu (yalnızca bu bilgisayarda, 127.0.0.1:8770).

Sitedeki soru kutusu soruyu buraya yollar; ince ayarlı model soruyu tek satırlık JSON komutuna çevirir.
Model sayı üretmez, hesap sitede yapılır.

Kullanım (Unsloth ortamında): python tools\\llm\\komut_sunucu.py [lora_klasoru]
  GET  /saglik -> {"ok": true}
  POST /sor    {"soru": "..."} -> {"komut": {...} | null, "ham": "modelin yazdığı", "ms": süre}
"""
import json
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).parent
LORA = sys.argv[1] if len(sys.argv) > 1 else "D:/AI/library/llm/yesil-hat-komut/lora"
PORT = 8770
IZINLI = {"http://127.0.0.1:8765", "http://localhost:8765", "https://yesilhatsa.github.io"}  # siteyi açan adresler
SISTEM = (HERE / "komut" / "sistem.txt").read_text(encoding="utf-8")

sys.stdout.reconfigure(encoding="utf-8")
print("Model yükleniyor, 1-2 dakika sürebilir...", flush=True)
import unsloth  # noqa: E402,F401
from unsloth import FastLanguageModel  # noqa: E402

model, tok = FastLanguageModel.from_pretrained(model_name=LORA, max_seq_length=1024, load_in_4bit=True)
FastLanguageModel.for_inference(model)
model.generation_config.max_length = None
kilit = threading.Lock()


def cevir(soru):
    ids = tok.apply_chat_template([{"role": "system", "content": SISTEM}, {"role": "user", "content": soru}],
                                  tokenize=True, add_generation_prompt=True, return_tensors="pt", return_dict=True).to("cuda")
    with kilit:
        out = model.generate(**ids, max_new_tokens=96, do_sample=False, pad_token_id=tok.eos_token_id)
    ham = tok.decode(out[0][ids["input_ids"].shape[1]:], skip_special_tokens=True).strip()
    try:
        komut = json.loads(ham)
        if not isinstance(komut, dict):
            komut = None
    except ValueError:
        komut = None
    return ham, komut


class Istek(BaseHTTPRequestHandler):
    def _yaz(self, kod, govde):
        veri = json.dumps(govde, ensure_ascii=False).encode("utf-8")
        self.send_response(kod)
        kaynak = self.headers.get("Origin")
        if kaynak in IZINLI:
            self.send_header("Access-Control-Allow-Origin", kaynak)
            self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(veri)))
        self.end_headers()
        self.wfile.write(veri)

    def do_OPTIONS(self):
        self._yaz(200, {})

    def do_GET(self):
        self._yaz(200, {"ok": True, "model": "MARS v0.2 + Yeşil Hat komut LoRA"}) if self.path == "/saglik" else self._yaz(404, {"hata": "yok"})

    def do_POST(self):
        if self.path != "/sor":
            return self._yaz(404, {"hata": "yok"})
        if self.headers.get("Origin") and self.headers.get("Origin") not in IZINLI:
            return self._yaz(403, {"hata": "izin yok"})
        try:
            n = int(self.headers.get("Content-Length") or 0)
            if n > 4096:
                return self._yaz(413, {"hata": "çok uzun"})
            soru = str(json.loads(self.rfile.read(n).decode("utf-8")).get("soru", "")).strip()[:200]
        except (ValueError, AttributeError):
            return self._yaz(400, {"hata": "geçersiz istek"})
        if not soru:
            return self._yaz(400, {"hata": "soru boş"})
        t = time.time()
        ham, komut = cevir(soru)
        ms = round((time.time() - t) * 1000)
        print(f"{ms:5d} ms | {soru} -> {ham}", flush=True)
        self._yaz(200, {"komut": komut, "ham": ham, "ms": ms})

    def log_message(self, *a):
        pass


if __name__ == "__main__":
    print(f"Hazır: http://127.0.0.1:{PORT}  (kapatmak için bu pencereyi kapat)", flush=True)
    ThreadingHTTPServer(("127.0.0.1", PORT), Istek).serve_forever()
