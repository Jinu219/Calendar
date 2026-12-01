# Calendar Window App 유지보수 맥락

## 제품

Calendar는 Windows 전용 데스크톱 캘린더 위젯이다. 메인 창은 닫을 때 종료하지 않고 트레이로 숨기지만, 동적으로 생성한 메모창은 닫을 때 반드시 파괴되어 창 라벨을 반환해야 한다.

## 기술 구성

- Tauri v2 + Rust: 트레이, 단일 인스턴스, 시작 프로그램, 창 레벨과 작업표시줄 동작
- React 19 + TypeScript + Vite: 전체 UI와 로컬 상태
- FullCalendar 6: 월간·주간 보기와 일정 드래그/크기 변경
- localStorage + 앱 데이터 폴더의 JSON 파일 미러(`persistItem`/`hydrateFromDisk`): 일정, 설정, 메모. 창 위치·캐시는 localStorage만

## 코드 책임

- `Calendar/src/pages/CalendarPage.tsx`: 메인 기능 조합만 담당한다. 반복 일정의 "이 날짜만/전체" 확인(`withScope`)도 여기서 한 곳으로 처리한다.
- `Calendar/src/components`: 표현과 사용자 입력을 담당한다. 모든 모달은 `ModalShell`(Esc·포커스 가두기·aria-modal), 버튼 묶음은 `SegmentedControl`, 추가/수정 폼은 `EventForm`을 쓴다.
- `Calendar/src/hooks`: 저장 상태 및 Tauri 창과 연결되는 부수 효과를 담당한다.
- `Calendar/src/utils`: React와 무관한 날짜·일정·공휴일 로직을 담당한다.
  - `todoUtils.ts`: 반복 회차 계산(`getOccurrenceStartOn`, `listOccurrenceStarts`, `isOccurrenceDone`)과 드래그 결과 반영(`shiftTodoToTiming`). 달력·타임라인·할 일 패널·알림이 모두 이것만 사용해야 서로 어긋나지 않는다.
  - `holidayUtils.ts`: 공휴일·대체공휴일을 법령 규칙으로 직접 계산한다. 공휴일 API는 미리 알 수 없는 날짜(임시공휴일)만 보탠다.
- `Calendar/src/dev/browserPreview.ts`: 개발 모드에서 Tauri 없이 일반 브라우저로 UI를 띄우기 위한 mock. 프로덕션 번들에는 포함되지 않는다.
- `Calendar/src-tauri/src/lib.rs`: 앱 시작(플러그인, 창 이벤트, 명령 등록)만 한다. 사용자가 고른 경로의 파일 읽기·쓰기(`read_text_file`/`write_text_file`)도 여기 있다(`storage.rs`는 고정 파일 이름만 쓰므로).
- `Calendar/src-tauri/src/window.rs`: 바탕화면 위젯 창 정책 — 스냅 막기(`snap_lock_wndproc`, `WM_DPICHANGED`), 바탕화면 감시, 창 보이기·숨기기, 창 레벨·작업 표시줄 명령.
- `Calendar/src-tauri/src/tray.rs`: 트레이 아이콘·메뉴·툴팁과 시작 프로그램(`apply_autostart` 하나로 메뉴와 설정을 맞춤).
- `Calendar/src-tauri/src/storage.rs`: 고정된 파일 이름(`todos`/`settings`/`memos`, `backups/calendar-backup-YYYY-MM-DD.json`)만 쓴다. ICS 다운로드(CORS 회피)도 여기서 한다.
- `Calendar/src-tauri/src/hotkey.rs`: Win+Alt+C(실패 시 Ctrl+Alt+C) 전역 단축키.
- `Calendar/mcp/server.mjs` + `Calendar/src/mcp/calendarTools.ts`: Claude 대화용 MCP 서버(stdio JSON-RPC). 도구는 `add_calendar_events`·`list_calendar_events` 두 개. `npm run build:mcp`가 `vite.mcp.config.ts`로 공유 TS까지 `mcp/dist/calendar-mcp.mjs` 하나로 묶는다. `src/mcp`와 거기서 쓰는 utils는 utils 배럴(Tauri를 끌어옴) 대신 개별 파일을 import한다.
- `Calendar/src/utils/inboxUtils.ts`: Claude가 보낸 항목 검증(`parseInboxEvent`) — MCP 서버와 앱이 같은 함수를 쓴다. `Calendar/src-tauri/src/inbox.rs`의 `take_inbox`가 `<앱 데이터>/inbox/*.json`을 읽고 지우며, `useAssistantInbox`가 2초마다(그리고 창 포커스 때) 가져가 `addTodos` 한 번으로 넣는다.
- `Calendar/src/utils/scheduleParser.ts`: 빠른 추가의 한국어 문장 규칙 파서(`parseScheduleText`) — 날짜(내일·다음 주 화요일·11/20·15일·이번 주말), 범위(~, 부터…까지), 시간(오후 3시 반, 3시~5시, 정오), 반복(매주 월수금·격주·평일·매달 N일·매년), 알림, #카테고리, "X까지" 마감. 결과는 `InboxEventInput`이라 `parseInboxEvent`를 거친다.
- `Calendar/src/utils/geminiUtils.ts` + `Calendar/src-tauri/src/gemini.rs`: ✨/Shift+Enter 때만 Gemini `generateContent`(무료 등급, `x-goog-api-key`, `responseJsonSchema`)로 문장을 읽는다. 키는 `Calendar/GeminiApiKey`, 모델은 Rust 허용 목록(`gemini-3.5-flash-lite`, `gemini-3.8-flash`)만.
- `Calendar/src/utils/timelineUtils.ts`: 타임라인 일/주/월 범위(`getTimelineRange`, 주는 일~토), 이동, 제목, 일 보기의 30분 칸 배치(`getDaySlots`).
- `Calendar/src-tauri/src/vault.rs`: Windows 자격 증명 관리자(CredWrite/CredRead/CredDelete) 공용 코드. `notion.rs`와 `gemini.rs`가 쓴다.
- `Calendar/src-tauri/src/notion.rs`: Notion 통합 토큰을 `Calendar/NotionToken`에 보관하고, `https://api.notion.com` 아래 `/v1/…` 경로로만 요청한다(`Notion-Version: 2025-09-03`, 메서드는 GET/POST/PATCH만).
- `Calendar/src/utils/notionUtils.ts`: 데이터베이스 열 구성, 일정 → 페이지 속성 변환, 내보낼 범위, 응답 오류 해석. `useNotion.ts`가 요청 순서·속도 제한·페이지 연결 표(`cwa:notion-map`)를 맡는다.

## 유지해야 할 불변 조건

1. 일정의 `date`와 `startDate`를 이동할 때 다일 일정의 기간을 보존한다.
2. FullCalendar의 종일 종료일은 exclusive이므로 저장 시 마지막 포함 날짜로 변환한다.
3. 메모창 간 데이터는 `storage` 이벤트로 동기화한다.
4. 메인 창에만 `CloseRequested` 숨김 정책을 적용한다.
5. Tauri capability에는 실제 프런트엔드에서 사용하는 창 권한만 둔다.
6. 저장 데이터를 읽을 때 이전 버전이나 손상된 JSON을 기본값으로 정규화한다.
7. 반복 일정의 특정 발생을 수정·삭제할 때는 원본 반복 규칙을 건드리지 않고 `Todo.exceptions`에 발생일을 추가하거나, 별도의 `repeat: "none"` 일정으로 분리한다.
8. `write_text_file`/`read_text_file` Rust 커맨드는 네이티브 다이얼로그로 사용자가 직접 고른 경로에만 사용한다(임의 경로를 프런트엔드에서 전달하지 않는다).
9. 업데이트 서명 개인키(`src-tauri/keys/*.key`)는 저장소에 커밋하지 않는다. `tauri.conf.json`에는 공개키만 둔다.
10. 완료 상태: 반복 없는 일정은 `done`, 반복 일정은 회차 시작일 목록 `doneDates`로 관리한다. 반복 일정의 `done`은 항상 `false`다.
11. 반복 일정을 드래그/리사이즈하면 범위를 묻는다. "이 날짜만"은 분리(`repeat: "none"`)하고, "전체"는 시리즈 시작일·`exceptions`·`doneDates`·`repeatEndDate`를 같은 일수만큼 함께 옮긴다. 한 번의 조작은 한 번의 Ctrl+Z로 되돌아가야 한다(여러 필드를 바꿔도 `mutate` 한 번).
12. 할 일 패널의 끌어서 순서 바꾸기는 `sortOrder`만 바꾼다. 날짜는 절대 바꾸지 않는다.
13. FullCalendar의 날짜 셀 콜백 인자에는 `dateStr`이 없다(타입이 임의 속성을 허용해 컴파일은 되지만 항상 `undefined`). `fmtDate(arg.date)`를 쓴다.
14. FullCalendar `changeView` 같은 동기 재렌더 호출은 React 커밋 중에 하지 않는다(다음 틱으로 미룬다).
15. 음력 공휴일 표(`LUNAR_HOLIDAYS`)는 2035년까지 있다(2031~2035는 천문 계산값). 이후 연도는 Intl 중국력으로 추정하므로 한국천문연구원 자료로 표를 늘려 둔다.
16. 중요한 저장은 `localStorage.setItem` 대신 `persistItem`을 쓴다(파일 미러와 저장 시각 기록). 시작 시 `hydrateFromDisk`가 렌더 전에 끝나야 한다.
17. 구독 캘린더 항목(`Todo.sourceId`)은 읽기 전용이다. `todos` 상태에 섞지 않고 표시할 때만 합친다(선택·수정·삭제·알림·통계 대상 아님).
18. 반복 회차 판정은 `doesOccurrenceStartOn` 하나가 결정한다. `listOccurrenceStarts`는 보이는 범위를 하루씩 훑으며 그것만 호출한다. 새 반복 규칙은 여기와 `describeRepeat`, ICS의 `toRepeat`만 고치면 된다.
19. 하위 체크리스트는 반복 없는 항목에만 둔다(회차별 상태를 만들지 않기 위해).
20. MCP 서버는 앱 데이터 파일(todos/settings/memos)을 절대 쓰지 않는다. 추가는 `inbox/`에 요청 파일 하나(임시 파일에 쓴 뒤 이름 바꾸기)로만 하고, 앱이 다시 검증해 넣는다. 그래서 앱이 켜져 있어도 저장 충돌이 없다.
21. 한 요청의 항목은 전부 통과해야 남긴다(하나라도 틀리면 아무것도 추가하지 않고 고칠 점을 돌려준다). 다시 시도해도 중복이 생기지 않게 하기 위해서다. 한 요청은 앱에서 Ctrl+Z 한 번으로 되돌아간다.
22. `take_inbox`는 고정 폴더의 `.json`만 읽고(256KB 초과·`.tmp` 제외), 읽은 파일은 바로 지운다. 동시 호출은 잠금으로 막아 같은 요청이 두 번 들어오지 않는다. 설정 "대화에서 일정 받기"(`assistantInbox`)가 꺼져 있으면 앱은 가져가지 않고, MCP 서버도 추가를 거절한다.
23. 앱 화면 안에는 유료 AI 호출을 두지 않는다(2026-11에 넣었던 Claude API 기능은 사용자 요청으로 제거, 기록은 6e4f461). Claude는 사용자의 대화 쪽에서 MCP로 들어오고, 앱 안 AI는 사용자의 무료 Gemini 키로 누를 때만 쓴다(30번).
24. 설정 서랍은 화면·일정·연동·앱 네 탭, 한 줄짜리 행(`SettingControls.tsx`)으로 만든다. 켜고 끄기는 `Switch`(role="switch"), 여러 값은 `SelectRow`, 설명 문장은 꼭 필요한 곳(Notion 설정 방법 등)에만 접어서 둔다.
25. Notion 토큰도 웹뷰로 돌려보내지 않고 localStorage·파일·백업에 쓰지 않는다. `notion_request`는 `/v1/`로 시작하고 `..`가 없는 경로만 받는다(웹뷰가 임의 주소로 토큰을 보내지 못하게).
26. Notion 연동은 앱 → Notion 한 방향이다. Notion 페이지를 지우거나 보관하지 않고, Notion의 변경을 앱으로 가져오지 않는다. 양방향은 충돌 규칙을 먼저 정한 뒤에만 넣는다.
27. Notion API는 데이터 소스 방식(2025-09-03)을 쓴다: 데이터베이스 → `data_sources[0].id` → 속성 조회·추가, 페이지 부모는 `data_source_id`. 같은 이름인데 종류가 다른 열은 덮어쓰지 않고 사용자에게 이름을 바꾸라고 알린다.
28. 내보내기는 항목마다 속성 지문을 저장해 바뀐 것만 보낸다. 요청 사이 350ms 간격, 429는 Retry-After만큼 기다려 최대 3번 다시 시도한다. 토큰·권한·네트워크 오류는 그 자리에서 멈추고, 항목 하나의 오류는 세고 계속한다.
29. 빠른 추가의 Enter는 항상 규칙 파서(`parseScheduleText`)만 쓰고 네트워크를 쓰지 않는다. 입력 중 미리보기도 같은 함수로 만든다. 새 표현은 `scheduleParser.ts`와 테스트에만 추가한다. "시" 뒤에는 조사만 허용(시험·시작을 시간으로 읽지 않게), 시간 앞 숫자가 날짜의 일부("11/20")면 시간이 아니다. 오전/오후 없는 1~6시는 오후, 7~12시는 그대로.
30. Gemini는 사용자가 ✨/Shift+Enter를 누를 때만 부르고, 문장·오늘 날짜/시각·선택한 날짜·카테고리 이름 외에는 보내지 않는다(다른 일정 금지). 키는 웹뷰로 돌려보내지 않는다. 응답은 `readGeminiResponse` → `parseInboxEvent`를 통과한 항목만 `addTodos` 한 번으로 넣고 실행 취소 토스트를 띄운다. 진행 중 중복 요청은 막고, 사용 횟수는 상태 업데이트 함수 밖에서 센다.
31. Gemini 요청에는 temperature 같은 생성 옵션을 넣지 않는다(Gemini 3 계열은 기본값 권장). 선택 필드는 null 대신 생략하도록 스키마를 만들고, 혹시 온 null은 지운 뒤 검증한다.
32. 반복 일정 범위는 "이 날짜만 / 이후 모두 / 전체" 세 가지다(`RecurrenceScope`). "이후 모두"는 지금 삭제에만 있다: `endSeriesBefore`가 `repeatEndDate`를 그 전날로 당기고 그날 이후의 `exceptions`·`doneDates`를 지우며, 앞에 남는 회차가 없으면 일정을 통째로 지운다. 수정·이동에 넣으려면 시리즈를 둘로 나누는 설계(이후 부분을 새 반복 일정으로)가 필요하다.
33. 브라우저 우클릭 메뉴(새로고침·다른 이름으로 저장)는 개발 모드 포함 두 창 모두에서 막는다(텍스트 입력칸은 잘라내기·붙여넣기 메뉴 유지). 새로고침·인쇄·저장·개발자 도구 키는 빌드에서만 막는다. 일정 우클릭은 수정(할 일 패널과 같음).
34. 트레이 아이콘은 `tray.rs`의 `TrayIconBuilder` 하나만 만든다. `tauri.conf.json`에 `app.trayIcon`을 넣으면 메뉴 없는 아이콘이 하나 더 생긴다. 앱 아이콘의 원본은 `src-tauri/icons/app-icon.svg`이고, 바꿀 때는 `tauri icon`으로 만든 뒤 저장소에 있는 파일(32x32·128x128·128x128@2x·icon.png·icon.ico·icon.icns·StoreLogo)만 교체한다. 16px 트레이에서 읽히도록 굵은 흰 선과 진한 바탕을 유지한다.
35. 메모는 달력 창과 메모창(분리 메모창 포함)이 함께 쓰므로, `useMemos`는 자기 창에서 고친 내용만 저장한다. 다른 창의 저장(storage 이벤트)은 `event.newValue` 대신 지금 저장된 값을 읽어 반영만 하고 다시 저장하지 않는다. 되저장하면 늦게 도착한 옛 값이 입력 중인 글자를 덮어 글자가 빠지거나 한글 조합이 깨진다.
36. 메모 서식은 글자 그대로 저장한다(`# `, `- `, `1. `, `- [ ] `, `**`, `*`, `~~`, 두 칸 = 들여쓰기 한 단계). 해석과 편집 계산은 `memoFormat.ts`의 순수 함수가 맡고, 메모는 클릭 전엔 `MemoRichView`로 꾸며 보여 주고 클릭하면 textarea로 원문을 고친다. 서식 버튼·단축키·목록 Enter는 `document.execCommand("insertText")`로 적용해 Ctrl+Z가 살아 있게 하고, 목록 Enter는 keydown이 아니라 `beforeinput`(insertLineBreak)에서 처리해 한글 조합을 Enter로 끝낼 때도 줄바꿈이 한 번만 일어나게 한다. 서식 버튼은 mousedown에서 기본 동작을 막아 커서가 메모에 남게 한다. 미리보기(할 일 패널)는 `memoPreviewText`로 표시를 뺀 글자만 보여 준다.
37. 메모창은 설정을 저장하지 않는다. 글꼴·글자 크기는 `useFollowTextSettings`로 읽기만 하고 storage 이벤트로 달력 창의 변경을 따른다(메모창에서 `useSettings`를 쓰면 메모 때처럼 옛 설정을 되저장할 수 있다). 메모 삭제는 바로 지우고 토스트의 실행 취소로 `restoreMemo`(원래 자리, 마지막 메모를 지워 생긴 빈 메모는 다시 뺌)를 부른다. 빈 메모는 토스트 없이 지운다. 분리 메모창은 토스트가 끝날 때까지 열어 두고, 되돌리지 않으면 그때 닫는다. 검색(Ctrl+F)은 일정 뒤에 메모를 최대 10개, 서식 표시를 뺀 첫 일치 줄(`findMemoLine`)로 보여 주고 고르면 그 메모를 연다.
38. 메모 하나에 분리 메모창은 하나다. `cwa:detached-memos`(창 이름 → 메모 id, `detachedMemos.ts`)로 어느 창이 어떤 메모를 띄웠는지 모든 창이 안다. 탭을 밖으로 끌면 먼저 `focusDetachedMemo`로 이미 열린 창을 앞으로 가져오고, 없을 때만 새 창을 만든다. 메모창은 따로 띄운 메모를 편집하지 않고 "따로 띄운 창에서 열려 있어요 [창 보기] [여기로 합치기]"를 보여 주며 탭에 ↗를 붙인다. 분리 창은 닫을 때 지도에서 자기를 지우고, 분리 창은 재시작 뒤 남지 않으므로 달력 창이 시작할 때 지도를 비운다. 다른 창을 앞으로 가져오려면 `core:window:allow-set-focus`가 필요하다.
39. 스타일은 `src/App.css`가 `src/styles/*.css`를 순서대로 불러오는 목차다. 뒤 파일이 앞 파일을 덮어쓰므로 `a11y.css`와 `themes.css`는 마지막에 둔다. 새 스타일은 해당 영역 파일에 넣는다(메모는 `memo.css`).
40. 반복 일정을 끌어 "전체" 옮기기는 `canShiftSeries`로 끌어 놓은 날에 실제로 회차가 떨어지는지 확인한다. 평일→토요일, "첫째 화요일", 31일(짧은 달에 당겨진 회차), 격주 두 요일이 주를 넘는 경우처럼 규칙이 따라가지 못하면 묻지 않고 "이 날짜만" 옮기고 토스트로 알린다(`applyTiming`도 같은 검사로 막는다).
41. 토스트의 실행 취소/다시 실행은 그 토스트가 말하는 변경에만 쓴다. `showHistoryToast` 뒤에 할 일 목록이 한 번 더 바뀌면 토스트를 닫는다. 여러 항목 완료 표시는 `toggleDoneMany` 한 번(실행 취소 한 번). 빠른 추가는 실패하면 입력한 문장을 지우지 않고, ✨ 읽는 중에는 Enter로 같은 문장을 또 넣지 않는다.
42. 시간 범위가 있는 일정으로 바꾸면(이동·수정·이 날짜만) `todoTime`(마감 시각)을 지운다. 남아 있으면 표시·알림이 새 시간 대신 옛 마감 시각을 쓴다. 저장된 시각은 `HH:MM`만 받는다(`normalizeTodos`).
43. 창: 배율이 다른 모니터로 옮길 때 스냅 막기 크기는 `WM_DPICHANGED`의 권장 크기로 맞춘다(ScaleFactorChanged는 tao가 크기를 바꾸기 전이라 옛 크기가 된다). 최소화된 창은 트레이·단축키·두 번째 실행에서 `reveal_main_window`로 되살리고, 최소화 중 위치(-32000)는 저장하지 않는다. 트레이에서 시작 프로그램을 바꾸면 `autostart-changed` 이벤트로 설정 화면에 알린다. inbox 파일은 지운 뒤에만 넘긴다. ICS 구독은 30초 시간 제한과 5MB 제한을 받으며 읽는다.
44. 메모 링크: `parseInline`이 `https://…`·`www.…`(ASCII만, 뒤에 붙은 한글 조사·문장 부호·짝 없는 괄호는 제외)와 `[글자](주소)`를 `href`가 있는 조각으로 만든다. 보기 화면의 링크는 WebView가 따라가지 않게 막고(preventDefault) Rust `open_url`로 기본 브라우저에서 연다. `open_url`은 http/https만, 공백·제어 문자·따옴표 없이 2048자까지 받고 `ShellExecuteW`로 연다. `tauri-plugin-opener`는 Tauri 본체를 함께 올려 `@tauri-apps/api` 고정 버전과 어긋나므로 쓰지 않는다.
45. 알림 소리는 앱이 직접 낸다. 알림 창(토스트)은 소리 없이 보내고(`sendNotification`에 sound를 넘기지 않으면 `tauri-winrt-notification`이 `<audio silent="true"/>`로 보낸다), 한 번 확인할 때 알림이 하나라도 나가면 `reminderSound`(기본 켜짐)일 때 Rust `play_reminder_sound`가 한 번 울린다. 토스트 자체 소리는 볼륨 믹서의 `시스템 소리`로 나가 그걸 음소거한 사람에겐 들리지 않기 때문이다. `sound.rs`는 `PlaySoundW`를 `SND_SYSTEM` 없이 불러 Calendar 앱 자체 음량으로 울리고, 소리 제어판의 `Notification.Reminder`(달력 알림) 소리를 먼저, 없으면 `%WINDIR%MediaWindows Notify Calendar.wav`를 쓴다. 방해 금지(자동 규칙 포함)가 켜져 있으면 알림 소리는 건너뛴다(WNF 조용한 시간 상태, 읽지 못하면 울림). 설정의 `들어보기`(preview)는 방해 금지와 상관없이 울린다. 알림이 안 뜨면 먼저 Windows 설정의 `알림` 전체 스위치(`HKCU…PushNotificationsToastEnabled`)를 확인한다.
46. 알림 시각은 `reminderPlan.ts`의 순수 함수 `planReminders`가 정한다(오늘·내일 시간 일정과 알림 시간, 아침 종일·마감 묶음, 건너뛴 어제는 따라잡을 때만). 화면 쪽 20초 확인은 안전망일 뿐이고, 정각은 Rust `schedule_reminder_wake`가 맡는다: `useReminders`가 다음 알림 시각(`nextReminderMoment`)을 넘기면 Rust 스레드가 그 시각까지 1초 이하 간격으로 벽시계를 보며 기다린 뒤 `reminder-wake`를 보내고, 화면은 받자마자 확인한다. 요청은 새로 올 때마다 앞의 것을 대신하고(세대 번호), 일정·알림 설정이 바뀌면 다시 계산한다. WebView 타이머는 창이 숨으면 느려지고, 통째로 잠드는 스레드는 PC 절전 시간을 세지 않으므로 둘 다에 기대지 않는다.
47. 창끼리 함께 쓰는 localStorage 값은 `hooks/useSharedStorage.ts`로만 다룬다: 두 창이 고치는 값은 `useSharedJsonState`(자기 변경만 저장, 다른 창 값은 받기만), 읽기만 하는 값은 `useStorageListener`(이벤트의 `newValue` 대신 지금 저장된 값을 읽음). `storage` 이벤트를 직접 듣는 코드를 새로 만들지 않는다. 일정(`useTodos`)과 설정(`useSettings`)은 달력 창 하나만 저장하므로 이 훅을 쓰지 않는다 — 다른 창에서 고치게 되면 이 훅으로 옮긴다.
48. 구조: `CalendarPage`는 훅과 컴포넌트를 잇기만 한다. 동작은 훅에 둔다 — 날짜 이동 `useCalendarNavigation`, 수정·삭제·끌어 옮기기 `useTodoEditing`, 선택 항목 단축키·복사·붙여넣기 `useSelectionActions`, 빠른 추가 `useQuickAdd`, 실행 취소 토스트 `useHistoryToast`, Notion `useNotionAutoExport`, 백업·업데이트 `useDataControls`(설정 화면에는 `backup`·`update` 묶음으로 넘김). 메모는 `MemoBoard`(조율)·`MemoTabs`·`MemoEditor`·`MemoElsewhere`와 `useDetachedMemoWindows`·`useMemoDeleteUndo`로 나눈다. 새 기능은 해당 훅·컴포넌트에 넣고 페이지에 처리 함수를 늘리지 않는다.

## 검증 기준

변경 후 `Calendar`에서 `npm run check`를 실행한다. 화면만 바뀐 경우에는 `npm run dev`로 띄운 http://localhost:1420 을 일반 브라우저에서 열어 확인할 수 있다(네이티브 기능은 mock). 창 동작 변경은 가능하면 `npm run tauri dev`에서 다음을 수동 확인한다.

- 메인 창 닫기 → 트레이로 숨김
- 메모창 닫기 → 실제 파괴 후 같은 슬롯 재사용
- 일정 이동·크기 변경 → 날짜와 기간 보존
- 메모 입력 → 다른 메모창에 동기화
- 트레이와 설정 화면의 시작 프로그램 상태 일치
- 반복 일정에서 "이 일정만" 수정/삭제 → 다른 발생은 그대로 유지
- 반복 일정 드래그 → 범위 선택 창, 취소하면 원래 자리로 복귀
- 반복 일정 한 회차 완료 → 그 날짜만 완료 표시
- 창 이동 후 재시작 → 같은 위치, 모니터를 뺀 뒤 재시작 → 화면 안에 표시
- 일정 삭제/이동 후 Ctrl+Z → 원상 복구, 다시 Ctrl+Y → 재적용
- 설정 → 데이터 백업 내보내기/가져오기 → 일정·메모·설정 복원
