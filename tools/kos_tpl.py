import json, numpy as np, onnxruntime as ort, sys, time
from tokenizers import Tokenizer
d = '/home/claude/models/kos/'
tok = Tokenizer.from_file(d + 'tokenizer.json'); tok.enable_truncation(32)
so = ort.SessionOptions(); so.intra_op_num_threads = 8
sess = ort.InferenceSession(d + 'model.onnx', so, providers=['CPUExecutionProvider'])
def emb(texts, mask_word=None, bs=256):
    out = []
    for s in range(0, len(texts), bs):
        enc = tok.encode_batch(texts[s:s + bs])
        ids = np.array([e.ids for e in enc], dtype=np.int64); am = np.array([e.attention_mask for e in enc], dtype=np.int64)
        h = sess.run(None, {'input_ids': ids, 'attention_mask': am})[0]
        m = am[..., None].astype(np.float32); v = (h * m).sum(1) / m.sum(1)
        out.append(v / np.linalg.norm(v, axis=1, keepdims=True))
    return np.concatenate(out).astype(np.float32)
words = json.load(open('/home/claude/data/eval_words.json', encoding='utf-8'))
idx = {w: i for i, w in enumerate(words)}
TPL = {'bare': '{}', 'tpl1': '{}에 대한 이야기', 'tpl2': '이것은 {}이다.'}
for name, t in TPL.items():
    t0 = time.time(); E = emb([t.format(w) for w in words])
    S = E @ E.T; np.fill_diagonal(S, 0)
    deg = int((S > 0.985).sum(1).astype(bool).sum())
    E -= E.mean(0); E /= np.linalg.norm(E, axis=1, keepdims=True)
    np.save(f'/home/claude/data/eval_kos_{name}.npy', E)
    print(f'== {name} ({time.time()-t0:.0f}s) words with near-duplicate vectors: {deg}')
    for q in ['오이', '가지', '사과', '고양이', '피아노', '군대', '눈물', '배', '커피', '전쟁', '학교', '경찰']:
        s = E @ E[idx[q]]; o = np.argsort(-s)[1:11]
        print(f'  {q}: ' + ' '.join(words[j] for j in o))
