"""Yeşil Hat - eğitilmiş modelle 174 hattın hepsi için yorum üretir ve siteye yazar.

Kullanım (Unsloth ortamında): python tools\llm\yorum_uret.py tools\llm\girdiler.json site\data\yorumlar.json
Yorumlar sitenin varsayılan ayarlarındaki sayılara göre yazılır. Her yorumda, girdide bulunmayan bir sayı geçiyorsa
o yorum siteye konmaz ve "atlanan" listesine yazılır (uydurma sayı önlemi).
"""
import json
import re
import sys

import unsloth  # noqa: F401
from unsloth import FastLanguageModel

LORA = "D:/AI/library/llm/yesil-hat-mars/lora"
SAYI = re.compile(r"\d+(?:\.\d{3})*(?:,\d+)?")
SERBEST = {"40"}  # AB'nin NO2 sınırı


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    src, out = sys.argv[1:3]
    data = json.load(open(src, encoding="utf-8"))
    model, tok = FastLanguageModel.from_pretrained(model_name=LORA, max_seq_length=1024, load_in_4bit=True)
    FastLanguageModel.for_inference(model)
    model.generation_config.max_length = None
    yorumlar, atlanan = {}, []
    for i, h in enumerate(data["hatlar"]):
        ids = tok.apply_chat_template([{"role": "system", "content": data["sistem"]}, {"role": "user", "content": h["girdi"]}],
                                      tokenize=True, add_generation_prompt=True, return_tensors="pt", return_dict=True).to("cuda")
        o = model.generate(**ids, max_new_tokens=400, do_sample=False, pad_token_id=tok.eos_token_id)
        y = tok.decode(o[0][ids["input_ids"].shape[1]:], skip_special_tokens=True, clean_up_tokenization_spaces=False).strip()
        fazla = sorted(set(SAYI.findall(y)) - set(SAYI.findall(h["girdi"])) - SERBEST)
        tam = y.endswith((".", "!", "?"))
        if fazla or not tam or not y.startswith(h["no"]) and h["no"] not in y[:80]:
            atlanan.append({"no": h["no"], "neden": "girdide olmayan sayı: " + ", ".join(fazla) if fazla else "yarım ya da hattı anmıyor", "yorum": y})
        else:
            yorumlar[h["no"]] = y
        if i % 20 == 0:
            print(i, "/", len(data["hatlar"]), flush=True)
    json.dump({"model": "MARS v0.2 (Llama 3.1 8B) + Yeşil Hat LoRA", "not": "Sitenin varsayılan ayarlarındaki sayılarla yazılmıştır.",
               "yorumlar": yorumlar}, open(out, "w", encoding="utf-8"), ensure_ascii=False)
    json.dump(atlanan, open(out.replace(".json", "_atlanan.json").replace("site/data", "tools/llm/sonuc").replace("site\data", "tools\llm\sonuc"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print("yazılan:", len(yorumlar), "| atlanan:", len(atlanan), [a["no"] for a in atlanan])


if __name__ == "__main__":
    main()
