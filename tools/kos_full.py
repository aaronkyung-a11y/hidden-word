import json, numpy as np, sys, time
sys.argv = ['x']
exec(open('/home/claude/scripts/kos_tpl.py', encoding='utf-8').read().split("words = json.load")[0])
FW = json.load(open('/home/claude/data/final_words.json', encoding='utf-8'))
t0 = time.time()
# 길이가 비슷한 것끼리 묶어 패딩 낭비를 줄인다
order = sorted(range(len(FW)), key=lambda i: len(FW[i]))
texts = [FW[i] + '에 대한 이야기' for i in order]
out = np.zeros((len(FW), 768), dtype=np.float32)
B = 512
for s in range(0, len(texts), B):
    out[order[s:s + B]] = emb(texts[s:s + B], bs=B)
    if (s // B) % 10 == 0: print(s, f'{time.time()-t0:.0f}s', flush=True)
np.save('/home/claude/data/kos_full.npy', out)
print('done', out.shape, f'{time.time()-t0:.0f}s')
