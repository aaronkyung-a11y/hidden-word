import json, sys, numpy as np, onnxruntime as ort, time
from tokenizers import Tokenizer
CFG = {
  'e5b': dict(prefix='query: ', pool='mean'),
  'bge': dict(prefix='', pool='cls'),
  'kos': dict(prefix='', pool='mean'),
}
def embed(model, words, bs=256, log=True):
    c = CFG[model]; d = '/home/claude/models/' + model + '/'
    tok = Tokenizer.from_file(d + 'tokenizer.json'); tok.enable_padding(); tok.enable_truncation(32)
    so = ort.SessionOptions(); so.intra_op_num_threads = 8
    sess = ort.InferenceSession(d + 'model.onnx', so, providers=['CPUExecutionProvider'])
    names = [i.name for i in sess.get_inputs()]
    out = []; t0 = time.time()
    for s in range(0, len(words), bs):
        enc = tok.encode_batch([c['prefix'] + w for w in words[s:s + bs]])
        ids = np.array([e.ids for e in enc], dtype=np.int64); am = np.array([e.attention_mask for e in enc], dtype=np.int64)
        feed = {'input_ids': ids, 'attention_mask': am}
        if 'token_type_ids' in names: feed['token_type_ids'] = np.zeros_like(ids)
        h = sess.run(None, feed)[0]
        if c['pool'] == 'cls': v = h[:, 0]
        else: m = am[..., None].astype(np.float32); v = (h * m).sum(1) / m.sum(1)
        v = v / np.linalg.norm(v, axis=1, keepdims=True); out.append(v.astype(np.float32))
        if log and (s // bs) % 20 == 0: print(model, s, '%.0fs' % (time.time() - t0), flush=True)
    return np.concatenate(out)
if __name__ == '__main__':
    model = sys.argv[1]
    W = json.load(open('/home/claude/data/final_words.json', encoding='utf-8'))
    meta = json.load(open('/home/claude/app/data/meta.json'))
    sub = sorted(set(meta['pool']) | set(meta['common'][:5000]))
    words = [W[i] for i in sub]
    E = embed(model, words)
    np.save(f'/home/claude/data/eval_{model}.npy', E); json.dump(words, open('/home/claude/data/eval_words.json', 'w', encoding='utf-8'), ensure_ascii=False)
    idx = {w: i for i, w in enumerate(words)}
    for q in ['오이', '가지', '사과', '고양이', '피아노', '경찰', '눈물', '학교', '배', '커피', '전쟁', '군대', '잣']:
        if q not in idx: continue
        s = E @ E[idx[q]]; o = np.argsort(-s)[1:13]
        print(f'{model} {q}: ' + ' '.join(f'{words[j]}' for j in o), '| r1=%.2f r12=%.2f med=%.2f' % (s[o[0]], s[o[-1]], np.median(s)))
