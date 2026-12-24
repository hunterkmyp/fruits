# 과일팡

같은 과일끼리 붙여 수박을 만드는 브라우저 게임입니다. https://hunterkmyp.github.io/fruits/

- 폰: 좌우로 밀어 겨누고 손을 떼면 떨어집니다. PC: 마우스 또는 ← → · Space
- 물리: planck.js (MIT, `lib/planck-LICENSE.txt`) · 글꼴: Do Hyeon (OFL, `assets/font/OFL-DoHyeon.txt`)
- 그림: `blender/make_art.py` 로 렌더 → `blender/pack.py` 로 묶음 (얼굴도 과일 표면에 입체로 렌더) · 온라인 순위: Firestore (`firestore.rules`)
- 배틀(2~4명): `net.js` (대기실 Firestore, 경기 WebRTC, 안 되면 Firestore). `firestore.rules` 를 콘솔에 게시해야 열림
- 서버컴 대전 서버: `net-server.js` 의 `GAME_SERVER` 에 주소(예: `wss://game.example.com`)를 적으면 대기실과 경기가 서버컴 서버로 감 (Firestore 사용량 0). 주소가 비었거나 서버가 꺼져 있으면 위의 `net.js` 판을 그대로 씀. 서버는 `game-server` 묶음 참고, 클라이언트는 `game-net.js`
