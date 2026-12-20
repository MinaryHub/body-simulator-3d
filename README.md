# Body Simulator 3D — 3D 인체 생체 상태 디지털 트윈 시뮬레이터

자세(생체역학) · 심리(신경·호르몬) · 음식(대사·생화학) **교차 피드백 상태 공간 엔진**과 개인별 **`UserProfile` 보정**, 실시간 **Three.js / React Three Fiber 3D 척추 리깅·히트맵 뷰포트**를 결합한 웹 시뮬레이터입니다.

## 스크린샷 (Screenshots)

### 음식물 기반 3D 장기 운동 · 장기 투시 모드 (v1.2)
![3D Visceral Organs Motility](screenshots/03-3d-visceral-organs.png)

### 3D 척추 리깅 · 듀얼 트윈 · 생체역학 히트맵
![3D Spine Digital Twin](screenshots/01-3d-spine-digital-twin.png)

### 24시간 타임라인 · 혈당/카페인 A/B 비교 · 교차 피드백 연쇄 로그
![Timeline Analytics and AB Comparison](screenshots/02-timeline-analytics-ab.png)

## 주요 기능

- **음식물 기반 3D 장기 운동 및 전신 변화 시뮬레이션 (v1.2, `src/components/viewport/VisceralOrgans3D.tsx`, `src/engine/foodCatalog.ts`, `src/components/food/FoodLabPanel.tsx`)**
  - 식도 → 위 → 소장 → 대장 **다중 구획 소화관 연쇄 이동**과 부속 장기(**간·담낭·췌장·심장·신장**) 실시간 3D 연동·수축·박동 시각화
  - **심장** 이중 피크(lub-dub) 박동(`bpm`), **식도** 음식 덩어리 하강, J자형 **위** 팽창 및 연동 파동(`cpm`)·위산 변색, **간** 해독/대사 발광, **담낭** CCK 수축, **췌장** 인슐린/효소 맥동, **소장·대장** 유미즙/잔여물 이동, **신장** 나트륨 여과 발광, **3D 복부 팽만 모핑**
  - **원클릭 음식 프리셋 7종**: `매운 라면 + 밥`, `삼겹살 + 소주 3잔`, `닭가슴살 현미 샐러드`, `달콤한 디저트 · 버블티`, `균형 한식 비빔밥`, `매운 떡볶이 · 튀김`, `미온수 + 요거트·과일`
  - **식후 6시간 자동 재생** 버튼 및 8개 장기 실시간 계측 카드, 기본 **`장기 운동 · 혈류`** 차트 탭

- **절차적 해부학 3D 인체 리깅 & 이중 레이어 시각화 (`src/lib/anatomyGeometry.ts`, `src/components/viewport/HumanBody3D.tsx`)**
  - 초타원 단면 로프팅 표피·근막 쉘 내부에 **24개 척추골(`C1~C7`, `T1~T12`, `L1~L5`)**, 추간판, 호흡 연동 흉곽 아치, 천골·장골, 승모근 밴드를 배치한 **23개 계층형 관절 리그**
  - `effectiveNeckAngleDeg`(거북목), `effectiveSlouchFactor`(라운드 숄더·흉추 후만), `pelvicTiltDeg` 실시간 본 회전 및 시선 역신전(S자 경추) 구현
  - **중력 방향 경추 유효 하중 벡터**(Hansraj 생체역학 곡선: 약 `5kg → 27kg`) 표시
  - **데스크 착석**(키보드/모니터 높이 정렬) / **직립 체형**(140~210cm 눈금자) 모드 및 레이어 전환(`장기 투시`, `듀얼 트윈`, `표면 히트맵`, `X-Ray 척추`)
  - 카메라 프리셋(`정면 장기`, `측면 경추·척추`, `3/4 입체 전신`, `후면 승모근·요추`)

- **개인화 보정 모듈 (`src/engine/calibrator.ts`)**
  - Mifflin-St Jeor 기초대사량(BMR), 연령별 근골격 회복 계수(`RecoveryMult`), 역학적 대사 배경 그룹 기본값, CYP1A2 카페인 반감기, 체격(BMI·신장 모멘트) 반영
  - 모든 기본 보정 계수를 UI에 투명하게 노출하고 **수동 민감도 오버라이드** 지원

- **24시간 교차 피드백 시뮬레이터 (`src/engine/simulator.ts`, `src/engine/presets.ts`)**
  - 고GL·저단백 식사 → 지연 인슐린 상승 → 식후 90~150분 반응성 저혈당(식곤증) → 거북목·굽음 자세 붕괴 연쇄 반응 모델링
  - 공복 고카페인 → 교감신경/코르티솔 급등 → 여키스-도슨 최적 각성점(`55`) 초과 과각성 집중력 저하
  - 50분 간격 스트레칭(`movementPulse`)에 따른 경추·승모근 피로 기울기 완화 및 **30일/90일 장기 체형 예측**
  - 3종 기본 프리셋(`직장인 기본 루틴`, `고강도 야근 · 번아웃`, `최적 밸런스 루틴`) 및 **A/B 시나리오 중첩 비교**

- **타임라인 에디터 & 다중 도메인 차트 (`src/components/timeline/TimelineEditor.tsx`, `src/components/charts/BioCharts.tsx`)**
  - 재생/일시정지, 배속(`1x / 30x / 120x`), `06:00 ~ 익일 06:00` 스크러빙, 이벤트 추가/편집/삭제(음식 세부 영양 슬라이더 포함)
  - 장기 운동·혈류 · 근골격 부하 · 혈당/카페인 · 집중력/각성 동기화 SVG 차트 및 교차 피드백 연쇄 로그

## 로컬 실행 및 검증

```bash
npm install
npm run dev      # 개발 서버 실행
npm test         # 생리학·장기 운동 타당성 및 16ms 성능 단위 테스트 (Vitest)
npm run build    # TypeScript 검사 및 프로덕션 빌드
```

## 기술 스택

- **Frontend**: React 19, TypeScript, Vite, Vanilla CSS
- **3D Engine**: Three.js, React Three Fiber (`@react-three/fiber`), `@react-three/drei`
- **Testing**: Vitest (생리학·장기 운동 타당성 9종 QA 스위트)

## 고지 사항

본 시뮬레이터의 대사·신경·생체역학 수치 및 인구통계별 보정 계수는 **교육·시뮬레이션 참고용 모델**이며, 의학적 진단·예방·치료·처방 도구가 아닙니다.
