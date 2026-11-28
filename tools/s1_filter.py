import re, sys, json, numpy as np
from kiwipiepy import Kiwi
src = sys.argv[1]
han = re.compile(r'^[가-힣]{1,8}$')
words, vecs, ranks = [], [], []
with open(src, encoding='utf-8', errors='ignore') as f:
    f.readline()
    for i, line in enumerate(f):
        sp = line.rstrip('\n').split(' ')
        w = sp[0]
        if not han.match(w): continue
        if len(sp) < 301: continue
        words.append(w); ranks.append(i)
        vecs.append(np.asarray(sp[1:301], dtype=np.float32))
print('hangul tokens', len(words))
kiwi = Kiwi()
keep = []
tags = {}
for idx, w in enumerate(words):
    toks = kiwi.tokenize(w)
    t = [(x.form, x.tag) for x in toks]
    ok = False
    if len(t) == 1 and t[0][0] == w and t[0][1] in ('NNG', 'NNP'):
        ok = True; tg = t[0][1]
    elif len(t) >= 2 and all(tag in ('NNG', 'NNP') for _, tag in t) and ''.join(f for f, _ in t) == w and len(w) >= 3:
        ok = True; tg = 'NNC'  # compound noun
    if ok:
        keep.append(idx); tags[w] = tg
print('nouns', len(keep))
W = [words[i] for i in keep]
V = np.stack([vecs[i] for i in keep])
R = np.array([ranks[i] for i in keep])
np.save('nouns_vec.npy', V); np.save('nouns_rank.npy', R)
with open('nouns.json', 'w', encoding='utf-8') as f:
    json.dump({'words': W, 'tags': [tags[w] for w in W]}, f, ensure_ascii=False)
from collections import Counter
print(Counter(tags.values()))
print(W[:80])
