"""Yeşil Hat - komut modelini eğitimde görmediği sorularla sınar (ayrılmış hat numaraları ve ilçeler dahil).

Kullanım (Unsloth ortamında): python tools\llm\komut_sina.py <lora_klasoru> tools\llm\komut
Bir cevap, JSON olarak beklenen komutla aynıysa doğru sayılır (metin alanlarında büyük-küçük harf ve Türkçe karakter farkı yok sayılır).
"""
import json
import sys

import unsloth  # noqa: F401
from unsloth import FastLanguageModel

FOLD = str.maketrans("çğıöşüÇĞİÖŞÜâ", "cgiosuCGIOSUa")


def norm(x):
    if isinstance(x, dict):
        return {k: norm(v) for k, v in sorted(x.items())}
    return x.translate(FOLD).lower().strip() if isinstance(x, str) else x


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    lora, klasor = sys.argv[1:3]
    rows = [json.loads(l)["messages"] for l in open(f"{klasor}/sinama.jsonl", encoding="utf-8")]
    model, tok = FastLanguageModel.from_pretrained(model_name=lora, max_seq_length=1024, load_in_4bit=True)
    FastLanguageModel.for_inference(model)
    model.generation_config.max_length = None
    dogru, yanlis = 0, []
    for m in rows:
        ids = tok.apply_chat_template(m[:2], tokenize=True, add_generation_prompt=True, return_tensors="pt", return_dict=True).to("cuda")
        out = model.generate(**ids, max_new_tokens=96, do_sample=False, pad_token_id=tok.eos_token_id)
        ham = tok.decode(out[0][ids["input_ids"].shape[1]:], skip_special_tokens=True).strip()
        try:
            ok = norm(json.loads(ham)) == norm(json.loads(m[2]["content"]))
        except ValueError:
            ok = False
        dogru += ok
        if not ok:
            yanlis.append({"soru": m[1]["content"], "beklenen": m[2]["content"], "model": ham})
    json.dump({"toplam": len(rows), "dogru": dogru, "yanlis": yanlis}, open(f"{klasor}/sinama_sonuc.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(f"doğru: {dogru} / {len(rows)}")
    for y in yanlis[:25]:
        print("  ", y["soru"], "| beklenen", y["beklenen"], "| model", y["model"])


if __name__ == "__main__":
    main()
