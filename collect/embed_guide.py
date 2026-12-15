"""지침 근거 검색: 문단과 시험 질문의 문장 임베딩

모델은 저장소의 법안 임베딩(collect/embed_bills.py)과 같은 paraphrase-multilingual-MiniLM-L12-v2 (384차원, 정규화).
출력: data/guide_emb.json {model, paras: [[...]], questions: [[...]]}  (소수 5자리)
사용: python collect/embed_guide.py
"""
import json
import os
import sys
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "collect", "_shim"))  # regex DLL 이 막힌 PC 용 (collect/_shim/regex 설명 참조)
sys.stdout.reconfigure(encoding="utf-8")
from sentence_transformers import SentenceTransformer  # noqa: E402

MODEL = "paraphrase-multilingual-MiniLM-L12-v2"
P = json.load(open(os.path.join(ROOT, "data", "guide_index.json"), encoding="utf-8"))["paras"]
Q = json.load(open(os.path.join(ROOT, "data", "guide_questions.json"), encoding="utf-8"))["questions"]
t = time.time()
m = SentenceTransformer(MODEL)
enc = lambda xs: [[round(float(v), 5) for v in r] for r in m.encode(xs, batch_size=32, normalize_embeddings=True, convert_to_numpy=True)]
out = {"model": MODEL, "paras": enc([p["text"] for p in P]), "questions": enc([q["q"] for q in Q])}
json.dump(out, open(os.path.join(ROOT, "data", "guide_emb.json"), "w", encoding="utf-8"), separators=(",", ":"))
print("임베딩 문단", len(P), "질문", len(Q), "·", round(time.time() - t), "초")
