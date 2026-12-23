# 과일팡

같은 과일끼리 붙여 수박을 만드는 브라우저 게임입니다. https://hunterkmyp.github.io/fruits/

- 폰: 좌우로 밀어 겨누고 손을 떼면 떨어집니다. PC: 마우스 또는 ← → · Space
- 물리: planck.js (MIT, `lib/planck-LICENSE.txt`) · 글꼴: Do Hyeon (OFL, `assets/font/OFL-DoHyeon.txt`)
- 그림: `blender/make_art.py` 로 렌더 → `blender/pack.py` 로 묶음 (얼굴도 과일 표면에 입체로 렌더) · 온라인 순위: Firestore (`firestore.rules`)
- 배틀(2~4명): `net.js` (대기실 Firestore, 경기 WebRTC, 안 되면 Firestore). `firestore.rules` 를 콘솔에 게시해야 열림
