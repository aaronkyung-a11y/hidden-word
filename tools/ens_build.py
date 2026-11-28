import json, numpy as np, sys, os
D_OUT = int(sys.argv[1]) if len(sys.argv) > 1 else 0
FW = json.load(open('/home/claude/data/final_words.json', encoding='utf-8')); N = len(FW)
ft = np.load('/home/claude/data/Y.npy').astype(np.float32)
ko = np.load('/home/claude/data/kos_full.npy').astype(np.float32)
rng = np.random.default_rng(0)
def prep(E):
    E = E - E.mean(0); E /= np.linalg.norm(E, axis=1, keepdims=True)
    a = rng.integers(0, N, 200000); b = rng.integers(0, N, 200000); m = a != b
    sd = np.std(np.sum(E[a[m]] * E[b[m]], 1))
    return E / np.sqrt(sd)
X = np.concatenate([prep(ft), prep(ko)], 1)
X /= np.linalg.norm(X, axis=1, keepdims=True)
mu = X.mean(0)
U, S, Vt = np.linalg.svd(X[rng.choice(N, 12000, replace=False)] - mu, full_matrices=False)
meta = json.load(open('/home/claude/app/data/meta.json'))
sample = rng.choice(meta['pool'], 150, replace=False)
def topk(M, q, k):
    s = M @ M[q]; s[q] = -9; return set(np.argpartition(-s, k)[:k])
def quant(Y):
    Y = Y / np.linalg.norm(Y, axis=1, keepdims=True); m = np.abs(Y).max(1, keepdims=True)
    Q = np.clip(np.round(Y / m * 127), -127, 127).astype(np.int8); Qf = Q.astype(np.float32)
    return Q, Qf / np.linalg.norm(Qf, axis=1, keepdims=True)
if not D_OUT:
    for D in [160, 224, 256, 320]:
        _, Yq = quant((X - mu) @ Vt[:D].T)
        o12 = np.mean([len(topk(X, q, 12) & topk(Yq, q, 12)) / 12 for q in sample])
        o100 = np.mean([len(topk(X, q, 100) & topk(Yq, q, 100)) / 100 for q in sample])
        print(D, 'overlap@12 %.2f @100 %.2f size %.1fMB' % (o12, o100, N * D / 1e6))
    sys.exit()
Q, Y = quant((X - mu) @ Vt[:D_OUT].T)
RANKS = [1, 6, 12, 20, 100, 1000]
anch = np.zeros((N, 8), dtype=np.float32); med = N // 2; p2 = int(N * 0.02)
kth = sorted(set([N - r for r in RANKS] + [med, p2]))
for s in range(0, N, 1024):
    Sm = Y[s:s + 1024] @ Y.T; rr = np.arange(Sm.shape[0]); Sm[rr, s + rr] = -2.0
    P = np.partition(Sm, kth, axis=1)
    for j, r in enumerate(RANKS): anch[s:s + 1024, j] = P[:, N - r]
    anch[s:s + 1024, 6] = P[:, med]; anch[s:s + 1024, 7] = P[:, p2]
out = '/home/claude/app/data2'; os.makedirs(out, exist_ok=True)
open(out + '/words.txt', 'w', encoding='utf-8').write('\n'.join(FW))
Q.tofile(out + '/vec.bin'); np.round(anch * 10000).astype(np.int16).tofile(out + '/anch.bin')
meta2 = dict(meta); meta2['v'] = 2; meta2['dim'] = D_OUT; meta2['model'] = 'fastText cc.ko.300 + ko-sroberta-multitask (앙상블, PCA)'
json.dump(meta2, open(out + '/meta.json', 'w'), separators=(',', ':'))
np.save('/home/claude/data/Y2.npy', Y)
print('written', N, D_OUT, os.path.getsize(out + '/vec.bin') / 1e6, 'MB')
