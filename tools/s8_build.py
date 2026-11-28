import json, numpy as np, os
from kiwipiepy import Kiwi
d = json.load(open('nouns.json', encoding='utf-8'))
W = d['words']; T = d['tags']; V = np.load('nouns_vec.npy')
sc = json.load(open('nouns_score.json'))
pool = []
for line in open('/home/claude/scripts/pool_ko.txt', encoding='utf-8'):
    if line.startswith('#'): continue
    for w in line.split():
        if w not in pool: pool.append(w)
singles = set('꽃 물 불 눈 비 돈 집 책 밤 낮 말 배 차 산 강 길 별 달 해 땅 숲 섬 손 발 코 입 귀 목 등 팔 피 뼈 살 털 꿈 잠 빵 밥 국 떡 술 쌀 콩 팥 파 무 감 귤 잣 꿀 옷 신 실 펜 칼 총 활 공 연 컵 병 솥 상 문 창 벽 방 층 탑 성 절 개 소 닭 쥐 뱀 곰 벌 새 학 게 굴 땀 빛 색 맛 향 힘 정 한 흥 덕 죄 법 왕 적 군 금 은 철 돌 흙 김 풀 못 톱 종 북 시 춤 약 간 위 혀 턱 똥 침 숨 넋 얼 혼 복 빚 값 표 줄 판 키 끈 빗 솔 붓 먹 벼 껌 젓 엿 묵 전 탕 찜 회 밀 쑥 깨 뿔 알 깃 삶 잼 돛 덫 솜 숯 쇠 뜰 담 늪 둑 샘 뺨 볼 품 짐 틈 꾀 낫 삽 체 키 쌈 잔 떼 굽 끝 끼 녘 닻 덩 띠 맘 멋 몫 밑 빔 뺑 섶 셈 손 쑥 앞 옆 위 장 짝 쪽 칸 탈 터 판 팥 편 폭 해 혹'.split())
k = Kiwi()
sel = []; nnp = nnc = 0
for i, (w, t) in enumerate(zip(W, T)):
    if w in singles or w in pool: sel.append(i); continue
    if len(w) == 1: continue
    if t == 'NNG' and sc[i] >= -16: sel.append(i)
    elif t == 'NNP' and sc[i] >= -15 and nnp < 4000: sel.append(i); nnp += 1
    elif t == 'NNC' and nnc < 2000 and len(w) <= 5:
        toks = k.tokenize(w)
        if len(toks) == 2 and all(x.score >= -13 for x in toks): sel.append(i); nnc += 1
sel = sorted(set(sel))
VW = [W[i] for i in sel]; VT = [T[i] for i in sel]
X = V[sel].astype(np.float64); X /= np.linalg.norm(X, axis=1, keepdims=True)
m = np.abs(X).max(1, keepdims=True)
Q = np.clip(np.round(X / m * 127), -127, 127).astype(np.int8)
Qf = Q.astype(np.float32); nrm = np.linalg.norm(Qf, axis=1)
Y = Qf / nrm[:, None]
N = len(VW); print('vocab', N, 'nnp', nnp, 'nnc', nnc)
RANKS = [1, 6, 12, 20, 100, 1000]
anch = np.zeros((N, 8), dtype=np.float32)
B = 1024
med = N // 2; p2 = int(N * 0.02)
kth = sorted(set([N - r for r in RANKS] + [med, p2]))
for s in range(0, N, B):
    S = Y[s:s + B] @ Y.T
    rr = np.arange(S.shape[0]); S[rr, s + rr] = -2.0
    P = np.partition(S, kth, axis=1)
    for j, r in enumerate(RANKS): anch[s:s + B, j] = P[:, N - r]
    anch[s:s + B, 6] = P[:, med]; anch[s:s + B, 7] = P[:, p2]
out = '/home/claude/app/data'
os.makedirs(out, exist_ok=True)
open(out + '/words.txt', 'w', encoding='utf-8').write('\n'.join(VW))
Q.tofile(out + '/vec.bin')
np.round(anch * 10000).astype(np.int16).tofile(out + '/anch.bin')
idx = {w: i for i, w in enumerate(VW)}
common = [i for i, t in enumerate(VT) if t == 'NNG' and len(VW[i]) >= 2][:6000]
meta = {'v': 1, 'n': N, 'dim': 300, 'ranks': RANKS + ['med', 'p2'],
        'pool': [idx[w] for w in pool], 'common': common}
json.dump(meta, open(out + '/meta.json', 'w'), separators=(',', ':'))
np.save('/home/claude/data/Y.npy', Y)
json.dump(VW, open('/home/claude/data/final_words.json', 'w', encoding='utf-8'), ensure_ascii=False)
print('done', N, 'pool', len(pool), 'common', len(common))
print('anchor sample 사과', anch[idx['사과']])
