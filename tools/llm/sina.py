"""Yeşil Hat - modeli sınama hatlarında dener ve yazdığı sayıları girdiyle karşılaştırır.

Kullanım (Unsloth ortamında):
  python tools\\llm\\sina.py <model_ya_da_lora_klasoru> <veri_klasoru> <cikti.json> [adet]

Ham modeli (eğitimsiz) denemek için model klasörünü, eğitilmiş hâli için LoRA klasörünü ver.
Her yanıt için: yanıtta geçen ve girdide bulunmayan sayılar listelenir ("uydurma sayı" adayı).
"""
import json
import re
import sys

import unsloth  # noqa: F401
from unsloth import FastLanguageModel

SAYI = re.compile(r"\d+(?:\.\d{3})*(?:,\d+)?")
SERBEST = {"40", "100", "2", "1", "3", "4", "5", "6"}  # AB sınırı, "100 üzerinden" ve cümle sayıları gibi


def sayilar(metin):
    return set(SAYI.findall(metin))


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    model_dir, data_dir, out = sys.argv[1:4]
    adet = int(sys.argv[4]) if len(sys.argv) > 4 else 15
    model, tok = FastLanguageModel.from_pretrained(model_name=model_dir, max_seq_length=1024, load_in_4bit=True)
    FastLanguageModel.for_inference(model)

    rows = [json.loads(x) for x in open(f"{data_dir}/sinama.jsonl", encoding="utf-8")]
    gorulen, secilen = set(), []
    for r in rows:  # her hattan bir örnek
        hat = r["messages"][1]["content"].split("\n")[0]
        if hat not in gorulen:
            gorulen.add(hat)
            secilen.append(r)
    secilen = secilen[:adet]

    sonuc, uydurma_toplam = [], 0
    for r in secilen:
        girdi = r["messages"][1]["content"]
        ids = tok.apply_chat_template(r["messages"][:2], tokenize=True, add_generation_prompt=True, return_tensors="pt", return_dict=True).to("cuda")
        cikti = model.generate(**ids, max_new_tokens=400, do_sample=False, pad_token_id=tok.eos_token_id)
        yanit = tok.decode(cikti[0][ids["input_ids"].shape[1]:], skip_special_tokens=True).strip()
        uydurma = sorted(sayilar(yanit) - sayilar(girdi) - SERBEST)
        uydurma_toplam += len(uydurma)
        sonuc.append({"hat": girdi.split("\n")[0], "yanit": yanit, "girdide_olmayan_sayilar": uydurma, "hedef": r["messages"][2]["content"]})
        print("=" * 70 + "\n" + girdi.split("\n")[0] + "\n" + yanit + "\n-> girdide olmayan sayılar:", uydurma or "yok")
    json.dump(sonuc, open(out, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(f"\n{len(sonuc)} yanıt | girdide olmayan sayı içeren yanıt: {sum(bool(s['girdide_olmayan_sayilar']) for s in sonuc)} | toplam {uydurma_toplam} sayı")


if __name__ == "__main__":
    main()
