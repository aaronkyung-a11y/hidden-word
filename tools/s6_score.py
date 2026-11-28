import json, numpy as np
from kiwipiepy import Kiwi
k = Kiwi()
d = json.load(open('nouns.json', encoding='utf-8'))
W = d['words']; T = d['tags']
sc = []
for w, t in zip(W, T):
    toks = k.tokenize(w)
    sc.append(sum(x.score for x in toks) if toks else -99)
json.dump(sc, open('nouns_score.json', 'w'))
sc = np.array(sc); T = np.array(T); W = np.array(W)
for lo, hi in [(-14, -13), (-15, -14), (-16, -15), (-17, -16), (-18, -17)]:
    m = (T == 'NNG') & (sc >= lo) & (sc < hi)
    print(lo, hi, m.sum(), ' '.join(W[m][:25]), ' | ', ' '.join(W[m][-25:]))
for th in [-14, -15, -16, -17]:
    print('NNG >=', th, ((T == 'NNG') & (sc >= th)).sum())
