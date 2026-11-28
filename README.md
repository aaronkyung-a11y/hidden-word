# 히든 워드 (Hidden Word)

AI가 매긴 단어 유사도로 상대의 숨은 단어를 맞히는 모바일 웹 게임(PWA).
넷플릭스 「데블스 플랜: 데드 어게인」 5일차 메인 매치 '히든 워드' 룰을 참고한 팬메이드 프로젝트입니다.

- **AI 대전**: AI 1~5명과 혼자 플레이 (오프라인 가능)
- **온라인 방**: 방 코드 5자리 / QR로 친구 초대, 방장이 AI 추가 가능
- **앱 공유 QR**: 홈 화면에 설치하는 PWA

## 구조
- `index.html` — 앱 전체 (빌드 결과, 단일 파일)
- `data/` — 명사 28,032개 · fastText 한국어 벡터(300차원 int8) · 순위 보정값
- `sw.js`, `manifest.webmanifest`, `icons/` — PWA
- `src/` — 원본 소스 (`engine.js` 룰·유사도·AI, `net.js` MQTT 온라인, `index.src.html` UI)
- `tools/` — 데이터 생성·빌드 스크립트, 출제용 명사 목록
- `versions/` — 버전별 스냅샷, 변경 내역은 `CHANGELOG.md`

## 유사도 데이터
fastText `cc.ko.300` (Common Crawl·위키백과, CC BY-SA 3.0) 벡터에서 Kiwi 형태소 분석으로 명사만 추렸습니다.
