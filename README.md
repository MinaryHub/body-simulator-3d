# Body Simulator 3D — 3D 인체 생체 상태 디지털 트윈 시뮬레이터

자세(생체역학) · 심리(신경·호르몬) · 음식(대사·생화학) **교차 피드백 상태 공간 엔진**과 개인별 **`UserProfile` 보정**, 실시간 **Three.js / React Three Fiber 3D 척추 리깅·히트맵 뷰포트**를 결합한 웹 시뮬레이터입니다.

## 스크린샷 (Screenshots)

### v3.0 다계통 생리 엔진 · 임상 생체 지표 · 동맥압/맥파 파형
![v3.0 Physiome Engine](screenshots/05-v3-physiome-engine.png)

### v3.1 수면 구조(Hypnogram) · 야간 혈압 강하 · 산소 운반 · 염증 축
![v3.1 Sleep architecture and inflammation](screenshots/06-sleep-inflammation.png)

### v2.0 스튜디오 콕핏 · 프레넬 X-Ray 피부 · 실시간 ECG/호흡/EGG 파형
![v2.0 Studio Cockpit](screenshots/04-v2-studio-cockpit.png)

### 음식물 기반 3D 장기 운동 · 장기 투시 모드 (v1.2)
![3D Visceral Organs Motility](screenshots/03-3d-visceral-organs.png)

### 3D 척추 리깅 · 듀얼 트윈 · 생체역학 히트맵
![3D Spine Digital Twin](screenshots/01-3d-spine-digital-twin.png)

### 24시간 타임라인 · 혈당/카페인 A/B 비교 · 교차 피드백 연쇄 로그
![Timeline Analytics and AB Comparison](screenshots/02-timeline-analytics-ab.png)

## 주요 기능

- **v3.0 다계통 생리 엔진 (`src/engine/physiology/`)**
  - 경험적 곡선을 걷어내고 **출판된 생리학 방정식**으로 다시 세운 8개 연성(coupled) 계통을 1분 격자에서 적분합니다.
  - **체성분·순환 기준값**: Deurenberg 체지방, Watson 총체수분, Nadler 혈액량, Du Bois 체표면적, Devine 표준체중, Mifflin-St Jeor 기초대사량, Tanaka 최대심박, Jose 고유심박
  - **소화관**: 십이지장 칼로리 브레이크, 칼로리 보존형 위 체질(sieving), Michaelis-Menten SGLT1 포도당 흡수, 담낭 수축을 부르는 CCK 용량-반응, 결장 식이섬유 발효, MMC 3상
  - **대사**: 명시적 플럭스 Bergman 최소모형, 간 초회통과 추출, **2상 인슐린 분비**(1상 dG/dt 버스트 + 2상 τ 11분), 글루카곤 역조절, Widmark + Michaelis-Menten 에탄올과 **ALDH2 유전형별 아세트알데하이드**
  - **순환·호흡**: MAP = CO × SVR, 압수용체 반사 적분, Frank-Starling, 폐포 환기 방정식, 폐포 기체 방정식, Severinghaus SpO₂ 곡선, **저산소 환기 반응**, Henderson-Hasselbalch
  - **체온·신장**: 중심→피부 열전도, **의복/노출 피부 병렬 방열 경로**, 습도 제한 증발, 삼투 부하 기반 요량, ADH·알도스테론, 갈증
  - **신경·생체역학**: Borbély 2과정 모형, 경쟁적 아데노신 길항제로서의 카페인, 코르티솔 CAR, 멜라토닌 DLMO, Nachemson/Wilke 추간판압, Xia & Frey Law 3구획 운동단위 피로
  - **수면 구조(AASM 단계)**: 약 90분 주기의 NREM-REM 순환을 N1/N2/N3/REM으로 분해하고(성인 표준 비율 6/56/18/20%), 서파수면은 전반부에 몰리고 REM은 새벽으로 갈수록 길어집니다. **Process S는 침대에 누운 시간이 아니라 서파활동(SWA)에 비례해 방전**되므로 조각난 밤은 같은 시간을 자도 덜 회복됩니다. 방광·통증·더위·알코올 반동에 의한 각성과 수면 효율, 단계별 자율신경 서명(N3 미주신경 우위 / REM 교감신경 활성)을 함께 계산합니다
  - **야간 혈압 강하(dipping)**: 압수용체가 방어하는 설정점 자체가 수면 중 낮아져, 주간 MAP 88 → 깊은수면 71 → REM 86의 정상 dipper 프로파일이 나타납니다
  - **산소 운반(Fick 원리)**: 헤마토크릿에서 유도한 헤모글로빈, 동맥·정맥 산소함량, 추출률을 계산하고 **VO₂ = CO × (CaO₂ − CvO₂) × 10 항등식이 매 스텝 성립**합니다. 1회 박출량은 실제 확장기 충만 시간으로 제한되며, 화학반사는 안정시 추출 범위를 넘어설 때만 열리는 예비 기전입니다(4000 m에서 산소함량 −21%를 심박출량 +15%로 받아 운반량 손실을 −10%로 억제)
  - **염증 축(IL-6 / CRP)**: 내장지방·수면 부채·기계적 부하·근육 마이오카인·아세트알데하이드가 IL-6를 올리고 코르티솔이 억제하며, CRP는 반감기 19시간의 1차 소실 미분방정식으로 **IL-6를 수 시간 지연해 추종**합니다. IL-6와 코르티솔은 인슐린 감수성을 함께 낮춰, 4시간 수면 후 동일한 식사에 혈당 AUC +7%·인슐린 +6%의 보상성 과인슐린혈증이 나타납니다
  - **성장호르몬·조직 회복**: GH는 서파수면에 동기화된 박동으로 분비되어(야간 최고 13 µg/L vs 주간 <1) 밤사이 근골격 회복 속도를 결정하고, 염증은 이를 늦춥니다
  - **적응형 적분기**: 변화가 빠른 구간은 1분, 정적인 구간은 5분 보폭으로 전진하며 폐루프(압수용체·체온)는 항상 세부 적분합니다. 고정 1분 해와 **모든 요약 지표에서 ~1% 이내** 일치하고, 24시간 1회 해는 워밍업 후 약 8 ms입니다.
  - **임상 검증 스위트** (`src/engine/__tests__/physiology.test.ts`): OGTT 곡선, 위 배출 반감기, Widmark 혈중알코올, 일주기 위상, 고도별 SpO₂, 추간판압 사다리, 수분·전해질 균형, 수면 단계 비율, 야간 혈압 강하, Fick 항등식, 고도 적응, IL-6/CRP 동역학, 알코올의 수면 구조 재편 등 44개 케이스를 **임상 참고치 범위**에 대해 검증

- **v2.0 스튜디오 콕핏 & 실시간 생체 파형 (`src/components/controls/LeftStudioPanel.tsx`, `src/components/inspector/OrganInspector.tsx`, `src/components/inspector/LiveWaveforms.tsx`)**
  - 데스크톱 **`100vh` 무스크롤 3컬럼 레이아웃**: 어떤 컨트롤을 조작해도 중앙 3D 인체가 항상 화면에 고정
  - **좌측 3탭**: `음식·장기`(식사 순서·속도 + 음식 7종 + 식후 6시간 자동 재생) | `자세·척추`(복압·역류·횡격막 영향 카드) | `프로필`(보정 계수·오버라이드)
  - **우측 장기 인스펙터**: 3D 장기/척추 클릭 시 카메라 자동 줌인 & 해설, **60fps 캔버스 심전도(ECG · HRV)**, **동맥압(중복맥 패임 포함)·맥파(SpO₂)**, **호흡·위전도(EGG)** 3중 파형 오실로스코프와 **참고치 색상 코딩 임상 생체 지표 패널**
  - **프로필 탭 환경 조건**: 기온·상대습도·고도·의복 단열(clo)이 체온 조절과 폐포 기체 교환 방정식에 직접 들어가고, 체력 수준(VO₂max·1회 박출량)과 ALDH2 유전형을 선택할 수 있습니다
  - **하단 고정 타임라인 독 & 슬라이드업 차트 드로어**

- **3D 사실성 업그레이드 & 장기 운동 시각화 (`src/lib/organShaders.ts`, `src/components/viewport/VisceralOrgans3D.tsx`, `src/components/viewport/HumanBody3D.tsx`)**
  - **프레넬 X-Ray 피부 셰이더 & 안면 홍조**: 시선 각도 기반 림 투시로 중앙을 맑게 열고, 알코올·매운맛 섭취 시 두부·목 홍조 표현
  - **폐·횡격막 호흡 연동** 및 **주요 혈관계(대동맥·경동맥·간문맥) 방향성 맥동 혈류 셰이더**
  - **습윤 PBR 장기(`serosaBumpMap` · `muscleFiberMap`)** 및 로컬 `<Environment>` `<Lightformer>` 반사
  - **실제 버텍스 벽면 연동 수축**: 위(비대칭 J자 반경)·소장·팽기(Haustra) 주름 대장 실시간 수축/이완 + LES 위식도 역류(GERD) 발광 경고
  - **안와·콧대·광대·귀·앞목 흉쇄유돌근(SCM)** 디테일 강화 및 식곤증 미세 고개 떨굼
  - **생리 지표 연동 피부**: 피부 혈류에 따른 홍조/창백, SpO₂ 저하 시 청색증, 발한 시 광택, 실제 심박에 맞춘 수축기 맥동
  - **1회 호흡량 연동 흉곽 확장**과 **추간판 크리프에 따른 일중 신장 감소**: 신장계 헤드보드가 매 프레임 두정부를 측정해 하루 동안 내려옵니다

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
npm test         # 임상 참고치 검증 44종 + 생리/자세 결합 12종 QA (Vitest, 총 56개)
npm run build    # TypeScript 검사 및 프로덕션 빌드
```

## 기술 스택

- **Frontend**: React 19, TypeScript, Vite, Vanilla CSS
- **3D Engine**: Three.js, React Three Fiber (`@react-three/fiber`), `@react-three/drei`, Custom GLSL Shaders
- **Testing**: Vitest (임상 검증 44종 + 생리·장기 운동·자세 결합 12종, 총 56개)

## 고지 사항

본 시뮬레이터의 대사·신경·생체역학 수치 및 인구통계별 보정 계수는 **교육·시뮬레이션 참고용 모델**이며, 의학적 진단·예방·치료·처방 도구가 아닙니다.
