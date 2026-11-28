# 히든 워드를 포함한 합성어(경찰→경찰관 등)는 기준 순위 계산에서 제외
import json, numpy as np
from collections import defaultdict
d = '/home/claude/app/data2/'
W = open(d + 'words.txt', encoding='utf-8').read().split('\n'); N = len(W)
meta = json.load(open(d + 'meta.json')); dim = meta['dim']
Q = np.fromfile(d + 'vec.bin', dtype=np.int8).reshape(N, dim).astype(np.float32)
Y = Q / np.linalg.norm(Q, axis=1, keepdims=True)
sub = defaultdict(list)
for j, w in enumerate(W):
    seen = set()
    for a in range(len(w)):
        for b in range(a + 2, len(w) + 1):
            t = w[a:b]
            if t != w and t not in seen: seen.add(t); sub[t].append(j)
RANKS = [1, 6, 12, 20, 100, 1000]
anch = np.zeros((N, 8), dtype=np.float32); med = N // 2; p2 = int(N * 0.02)
kth = sorted(set([N - r for r in RANKS] + [med, p2]))
excl_counts = []
for s in range(0, N, 1024):
    Sm = Y[s:s + 1024] @ Y.T
    for r in range(Sm.shape[0]):
        h = s + r; Sm[r, h] = -2.0
        ex = sub.get(W[h], []) if len(W[h]) >= 2 else []
        if ex: Sm[r, ex] = -2.0
        excl_counts.append(len(ex))
    P = np.partition(Sm, kth, axis=1)
    for j, rk in enumerate(RANKS): anch[s:s + 1024, j] = P[:, N - rk]
    anch[s:s + 1024, 6] = P[:, med]; anch[s:s + 1024, 7] = P[:, p2]
np.round(anch * 10000).astype(np.int16).tofile(d + 'anch.bin')
pool = meta['pool']
print('excluded per word: mean %.1f, pool mean %.1f, max %d' % (np.mean(excl_counts), np.mean([excl_counts[i] for i in pool]), max(excl_counts)))
