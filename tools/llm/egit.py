"""Yeşil Hat - MARS v0.2 (Llama 3.1 8B) üzerine "hat yorumu" LoRA eğitimi.

Kullanım (Unsloth ortamında):
  D:\\AI\\library\\unsloth\\env\\Scripts\\python.exe tools\\llm\\egit.py <model_klasoru> <veri_klasoru> <cikti_klasoru> [--deneme]

--deneme: yalnızca 10 adım çalışır (kurulumun eğitim yapabildiğini görmek için).
Çıktı: <cikti_klasoru>\\lora (yaklaşık 100-200 MB'lık LoRA eki; ana model değişmez).
"""
import sys

import unsloth  # noqa: F401  (transformers'tan önce içe aktarılmalı)
from unsloth import FastLanguageModel
from unsloth.chat_templates import train_on_responses_only
from datasets import load_dataset
from trl import SFTConfig, SFTTrainer

MAX_LEN = 1024


def main():
    model_dir, data_dir, out_dir = sys.argv[1:4]
    if sys.platform == "win32":  # eğitim sürerken bilgisayarın boşta uykuya geçmesini engeller (kapak kapatmayı engellemez)
        import ctypes
        ctypes.windll.kernel32.SetThreadExecutionState(0x80000001)
    deneme = "--deneme" in sys.argv

    model, tok = FastLanguageModel.from_pretrained(model_name=model_dir, max_seq_length=MAX_LEN, load_in_4bit=True)
    model = FastLanguageModel.get_peft_model(
        model, r=16, lora_alpha=16, lora_dropout=0, bias="none",
        target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"],
        use_gradient_checkpointing="unsloth", random_state=3407, max_seq_length=MAX_LEN,
    )

    ds = load_dataset("json", data_files=f"{data_dir}/egitim.jsonl", split="train")
    ds = ds.map(lambda ex: {"text": tok.apply_chat_template(ex["messages"], tokenize=False)}, remove_columns=ds.column_names)
    uzun = max(len(tok(t)["input_ids"]) for t in ds.select(range(min(200, len(ds))))["text"])
    print("örnek sayısı:", len(ds), "| en uzun örnek (ilk 200):", uzun, "token")

    trainer = SFTTrainer(
        model=model, tokenizer=tok, train_dataset=ds,
        args=SFTConfig(
            max_seq_length=MAX_LEN, per_device_train_batch_size=2, gradient_accumulation_steps=4,
            warmup_steps=10, learning_rate=2e-4, lr_scheduler_type="linear", weight_decay=0.01,
            num_train_epochs=2, max_steps=10 if deneme else -1,
            logging_steps=5 if deneme else 20, report_to="none",
            save_strategy="no" if deneme else "steps", save_steps=40, save_total_limit=2,  # yarıda kesilirse kaldığı yerden sürer
            optim="adamw_8bit", seed=3407, output_dir=f"{out_dir}/ara", dataset_num_proc=1,
        ),
    )
    # Kayıp yalnızca asistanın yazdığı kısımdan hesaplanır (girdi verisi ezberletilmez).
    trainer = train_on_responses_only(
        trainer,
        instruction_part="<|start_header_id|>user<|end_header_id|>\n\n",
        response_part="<|start_header_id|>assistant<|end_header_id|>\n\n",
    )
    import glob
    kayit = sorted(glob.glob(f"{out_dir}/ara/checkpoint-*"), key=lambda d: int(d.rsplit("-", 1)[1]))
    if kayit and not deneme:
        print("kaldığı yerden sürüyor:", kayit[-1])
    sonuc = trainer.train(resume_from_checkpoint=kayit[-1] if kayit and not deneme else None)
    print("eğitim kaybı:", round(sonuc.training_loss, 4), "| süre (dk):", round(sonuc.metrics["train_runtime"] / 60, 1))
    if not deneme:
        model.save_pretrained(f"{out_dir}/lora")
        tok.save_pretrained(f"{out_dir}/lora")
        print("kaydedildi:", f"{out_dir}/lora")


if __name__ == "__main__":
    main()
