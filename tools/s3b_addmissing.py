import json, numpy as np
d = json.load(open('nouns.json', encoding='utf-8'))
W = d['words']; T = d['tags']; V = np.load('nouns_vec.npy'); R = np.load('nouns_rank.npy')
widx = set(W)
need = set()
for line in open('/home/claude/scripts/pool_ko.txt', encoding='utf-8'):
    if line.startswith('#'): continue
    need |= set(line.split())
need |= set('꽃 물 불 눈 비 돈 집 책 밤 낮 말 배 차 산 강 길 별 달 해 땅 숲 섬 손 발 코 입 귀 목 등 팔 피 뼈 살 털 꿈 잠 빵 밥 국 떡 술 쌀 콩 팥 파 무 감 귤 잣 꿀 옷 신 실 펜 칼 총 활 공 연 컵 병 솥 상 문 창 벽 방 층 탑 성 절 개 소 닭 쥐 뱀 곰 벌 새 학 게 굴 땀 빛 색 맛 향 힘 정 한 흥 덕 죄 법 왕 적 군 금 은 철 돌 흙 김 풀 못 톱 종 북 시 춤 약 간 위 혀 턱 똥 침 숨 넋 얼 혼 복 빚 값 표 줄 판 키 끈 빗 솔 붓 먹 벼 껌 젓 엿 묵 전 탕 찜 회 밀 쑥 깨 뿔 알 깃 선생님 손님 기쁨 슬픔 봄 가지 하마 판다 가재 치마 사장님 아주머니 아저씨 할아버지 그림 놀이 웃음 울음 믿음 걸음 얼음 마음 죽음 싸움 춤 꿈 잠 삶 앎 기쁨 아픔 배고픔 그리움 외로움 즐거움 두려움 부끄러움 고마움'.split())
need = [w for w in need if w not in widx]
print('looking for', len(need))
found = {}
with open('top400k.vec', encoding='utf-8', errors='ignore') as f:
    f.readline()
    for i, line in enumerate(f):
        w = line.split(' ', 1)[0]
        if w in need and w not in found:
            sp = line.rstrip('\n').split(' ')
            if len(sp) >= 301:
                found[w] = (i, np.asarray(sp[1:301], dtype=np.float32))
print('found', len(found), 'not found', [w for w in need if w not in found])
# insert keeping frequency order
items = list(zip(W, T, list(V), list(R)))
for w, (r, v) in found.items():
    items.append((w, 'NNG', v, r))
items.sort(key=lambda x: x[3])
W2 = [x[0] for x in items]; T2 = [x[1] for x in items]
np.save('nouns_vec.npy', np.stack([x[2] for x in items])); np.save('nouns_rank.npy', np.array([x[3] for x in items]))
json.dump({'words': W2, 'tags': T2}, open('nouns.json', 'w', encoding='utf-8'), ensure_ascii=False)
print('total nouns', len(W2))
