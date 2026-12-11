뭐라고? 웹페이지 통합본

구성
- index.html: 기존 웹페이지에 강아지 커서 추적 스크립트와 해석 페이지 애니메이션을 연결한 파일
- assets/puppy-hero.js: 투명 스프라이트 기반 커서 추적 스크립트
- assets/puppy-spritesheet-150f-transparent.png: 강아지 스프라이트 시트
- assets/puppy-glass-transparent.webm: 해석 페이지 안경 쓰기 애니메이션

실행
1. 압축을 푼 폴더 구조를 그대로 유지합니다.
2. 폴더에서 터미널을 열고 `python -m http.server 8000` 실행합니다.
3. 브라우저에서 http://localhost:8000 을 엽니다.

주의
- file:// 로 직접 열기보다 로컬 서버로 실행하는 것을 권장합니다.
- 기존 페이지의 다른 기능과 스타일은 원본을 유지했습니다.

변경 내역 (홈 화면 배치)
- 홈: 인사말 → 강아지 → 입력창 순서로 중앙 배치 (참고 이미지 기준)
- 강아지: 투명 스프라이트가 흰 배경에서 보이지 않던 문제(mix-blend-mode: screen) 제거
- puppy-hero.js: data-scope="window" 지원 (화면 어디서든 커서를 따라 시선 이동)
- 입력창 확대 및 하단으로 소폭 이동, 상단 중앙에 불투명도 20% 크레딧 문구 추가
- 좌측 상단 텍스트 로고를 assets/mworago-logo.png 이미지로 교체 (크기는 기존 텍스트와 비슷하게 18px)
- GmarketSans를 assets/fonts/ 에 woff2로 내장(Medium=400~500, Bold=700~900). 외부 CDN 없이도 배포 링크에서 표시됨 (CDN은 예비로만 유지)
- puppy-hero.js: 커서의 위/아래 위치도 반영하는 2D 시선 매핑 (우측 상단·좌측 상단 등 8방향 포즈 사용)

[하이퍼클로바X 연결]
- 화면: 기본으로 /api/chat 을 호출 (window.MWORAGO_CHAT_ENDPOINT 로 다른 주소 지정 가능)
- 서버: api/chat.js → https://clovastudio.stream.ntruss.com/v1/openai/chat/completions (OpenAI 호환, 모델 HCX-005)
- 설정: Vercel 환경변수 CLOVASTUDIO_API_KEY 등록 후 재배포 (CLOVA Studio [API 키]에서 발급한 테스트/서비스 키)
- 로컬 확인: vercel dev (단순 정적 서버에서는 /api/chat 이 없어 안내 문구가 나옵니다)
- 시스템 프롬프트(강아지 말투/답변 길이)는 api/chat.js 의 SYSTEM_PROMPT 에서 수정
- 상단 중앙 문구: 420px 이하에서 두 줄로 표시
