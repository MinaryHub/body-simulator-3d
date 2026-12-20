# Body Simulator 3D — 3D 인체 생체 상태 디지털 트윈 시뮬레이터

자세(생체역학) · 심리(신경·호르몬) · 음식(대사·생화학) **교차 피드백 상태 공간 엔진**과 개인별 **`UserProfile` 보정**, 실시간 **Three.js / React Three Fiber 3D 척추 리깅·히트맵 뷰포트**를 결합한 웹 시뮬레이터입니다.

## 스크린샷 (Screenshots)

### v2.0 스튜디오 콕핏 · 프레넬 X-Ray 피부 · 실시간 ECG/호흡/EGG 파형
![v2.0 Studio Cockpit](screenshots/04-v2-studio-cockpit.png)

### 음식물 기반 3D 장기 운동 · 장기 투시 모드 (v1.2)
![3D Visceral Organs Motility](screenshots/03-3d-visceral-organs.png)

### 3D 척추 리깅 · 듀얼 트윈 · 생체역학 히트맵
![3D Spine Digital Twin](screenshots/01-3d-spine-digital-twin.png)

### 24시간 타임라인 · 혈당/카페인 A/B 비교 · 교차 피드백 연쇄 로그
![Timeline Analytics and AB Comparison](screenshots/02-timeline-analytics-ab.png)

## 주요 기능

- **v2.0 스튜디오 콕핏 & 실시간 생체 파형 (`src/components/controls/LeftStudioPanel.tsx`, `src/components/inspector/OrganInspector.tsx`, `src/components/inspector/LiveWaveforms.tsx`)**
  - 데스크톱 **`100vh` 무스크롤 3컬럼 레이아웃**: 어떤 컨트롤을 조작해도 중앙 3D 인체가 항상 화면에 고정
  - **좌측 3탭**: `음식·장기`(식사 순서·속도 + 음식 7종 + 식후 6시간 자동 재생) | `자세·척추`(복압·역류·횡격막 영향 카드) | `프로필`(보정 계수·오버라이드)
  - **우측 장기 인스펙터**: 3D 장기/척추 클릭 시 카메라 자동 줌인 & 해설, **60fps 캔버스 심전도(ECG · HRV)** 및 **호흡·위전도(EGG)** 이중 파형 오실로스코프
  - **하단 고정 타임라인 독 & 슬라이드업 차트 드로어**

- **3D 사실성 업그레이드 & 장기 운동 시각화 (`src/lib/organShaders.ts`, `src/components/viewport/VisceralOrgans3D.tsx`, `src/components/viewport/HumanBody3D.tsx`)**
  - **프레넬 X-Ray 피부 셰이더 & 안면 홍조**: 시선 각도 기반 림 투시로 중앙을 맑게 열고, 알코올·매운맛 섭취 시 두부·목 홍조 표현
  - **폐·횡격막 호흡 연동** 및 **주요 혈관계(대동맥·경동맥·간문맥) 방향성 맥동 혈류 셰이더**
  - **습윤 PBR 장기(`serosaBumpMap` · `muscleFiberMap`)** 및 로컬 `<Environment>` `<Lightformer>` 반사
  - **실제 버텍스 벽면 연동 수축**: 위(비대칭 J자 반경)·소장·팽기(Haustra) 주름 대장 실시간 수축/이완 + LES 위식도 역류(GERD) 발광 경고
  - **안와·콧대·광대·귀·앞목 흉쇄유돌근(SCM)** 디테일 강화 및 식곤증 미세 고개 떨굼

- **음식물 기반 다중 구획 소화 & 자세×소화 양방향 모델 (`src/engine/simulator.ts`, `src/engine/foodCatalog.ts`)**
  - **원클릭 음식 프리셋 7종**: `매운 라면 + 밥`, `삼겹살 + 소주 3잔`, `닭가슴살 현미 샐러드`, `달콤한 디저트 · 버블티`, `균형 한식 비빔밥`, `매운 떡볶이 · 튀김`, `미온수 + 요거트·과일`
  - **식사 순서(`채소·단백 먼저` / `일반` / `탄수 먼저`) & 식사 속도(`천천히` / `보통` / `빠르게`)** 효과 반영
  - **구부정한 자세 + 위 팽만 → 복압 상승 · 위식도 역류(GERD) 위험 증가 · 횡격막 가동률 저하 · 호흡수 증가 · HRV 저하**

- **절차적 해부학 3D 척추 리깅 & 이중 레이어 (`src/lib/anatomyGeometry.ts`, `src/components/viewport/HumanBody3D.tsx`)**
  - **24개 척추골(`C1~C7`, `T1~T12`, `L1~L5`)**, 추간판, 호흡 연동 흉곽 아치, 천골·장골, 승모근 밴드를 배치한 **23개 계층형 관절 리그**
  - 중력 방향 경추 유효 하중 벡터(Hansraj 곡선: 약 `5kg → 27kg`), 직립/착석 모드, 레이어 전환(`장기 투시`, `듀얼 트윈`, `표면 히트맵`, `X-Ray 척추`)

- **개인화 보정 & 24시간 교차 피드백 시뮬레이터 (`src/engine/calibrator.ts`, `src/engine/presets.ts`)**
  - Mifflin-St Jeor BMR, 연령별 근골격 회복 계수, 유전·대사 배경 그룹 기본값, CYP1A2 카페인 반감기, 수동 오버라이드
  - 고GL 반응성 저혈당(식곤증) → 자세 붕괴, 공복 고카페인 과각성, 50분 스트레칭 완화, 30일/90일 장기 체형 예측 및 **A/B 시나리오 비교**

## 로컬 실행 및 검증

```bash
npm install
npm run dev      # 개발 서버 실행
npm test         # 생리학·장기 운동·GERD·HRV 타당성 및 16ms 성능 테스트 (Vitest)
npm run build    # TypeScript 검사 및 프로덕션 빌드
```

## 기술 스택

- **Frontend**: React 19, TypeScript, Vite, Vanilla CSS
- **3D Engine**: Three.js, React Three Fiber (`@react-three/fiber`), `@react-three/drei`, Custom GLSL Shaders
- **Testing**: Vitest (생리학·장기 운동·자세 결합 12종 QA 스위트)

## 고지 사항

본 시뮬레이터의 대사·신경·생체역학 수치 및 인구통계별 보정 계수는 **교육·시뮬레이션 참고용 모델**이며, 의학적 진단·예방·치료·처방 도구가 아닙니다.
