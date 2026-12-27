const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const code=n=>fs.readFileSync(__dirname+'/../'+n,'utf8');
const ctx=vm.createContext({});vm.runInContext(code('ical.js'),ctx);vm.runInContext(code('parse.js'),ctx);
const {row,minute,exportICS,parseICS,parseText}=ctx.Plan;
const t=Date.parse('2026-10-13T10:00:00+09:00');
const {check}=require('../alerts.js');
const parse=s=>parseText(s,'','auto',t).rows;
vm.runInContext(code('brief.js'),ctx);
const summarize=(text,title='',posted=t)=>ctx.Brief.analyze({text,title,posted});
test('공지에서 휴강과 온라인 보강, 연장된 기한을 각각 추출',()=>{
 const r=summarize('개인 사정으로 10월 15일 수업은 휴강합니다. 보강은 온라인 영상으로 대체하며, 기존 과제 제출 기한은 10월 20일 오후 11시 59분까지로 연장합니다.');
 assert.equal(r.length,3);
 assert.equal(r[0].label,'휴강');assert.equal(r[0].day,'2026-10-15');assert.equal(r[0].time,'');
 assert.equal(r[1].label,'보강');assert.equal(r[1].detail,'온라인 영상');assert.equal(r[1].day,'');
 assert.equal(r[2].label,'과제 기한 연장');assert.equal(r[2].day,'2026-10-20');assert.equal(r[2].time,'23:59');assert.match(r[2].evidence,/과제 제출/);
});
test('게시일 기준 날짜, 연말 경계, 자정, 시험 장소와 영상 마감',()=>{
 const r=summarize('내일 오전 10시 강의실을 과학관 302호로 변경합니다.\n다음 주 금요일 오후 2시 반에 기말고사를 봅니다.\n출석 인정 기한은 모레 24:00까지입니다.');
 assert.equal(r[0].day,'2026-10-14');assert.equal(r[0].detail,'과학관 302호');
 assert.equal(r[1].day,'2026-10-23');assert.equal(r[1].label,'기말고사');assert.equal(r[1].time,'14:30');
 assert.equal(r[2].kind,'video');assert.equal(r[2].day,'2026-10-16');assert.equal(r[2].time,'00:00');
 const [next]=summarize('마감은 1/3 오후 6시입니다.','개인 과제 안내',Date.parse('2026-12-28'));
 assert.equal(next.day,'2027-01-03');assert.match(next.note,/연도/);
});
test('변경 전후 구분, 부정문과 기한 불명확한 공지에 대한 처리',()=>{
 const [change]=summarize('과제 기한을 2026.10.14 14:00에서 2026.10.18 16:30으로 변경합니다.');
 assert.equal(change.day,'2026-10-18');assert.equal(change.time,'16:30');
 assert.equal(summarize('휴강하지 않습니다. 휴강 아님. 과제 제출 기한 연장은 없습니다. 보강은 취소합니다. 수업은 정상 진행합니다.').length,0);
 const [multiple]=summarize('과제 제출일은 10/14 또는 10/18 중 하나입니다.');
 assert.equal(multiple.day,'');assert.match(multiple.note,/여러/);
 const [invalid]=summarize('과제 기한: 2026-02-30 26:99');
 assert.equal(invalid.day,'');assert.equal(invalid.time,'');
 assert.equal(summarize('자료를 첨부합니다.').length,0);
});
test('여러 줄의 시험 시간과 장소를 묶고 모호한 시각은 임의 지정하지 않음',()=>{
 const r=summarize('기말고사 일정\n일시: 11월 30일(월) 10:30-11:45\n장소: 공학관 303호');
 assert.equal(r.length,1);assert.equal(r[0].day,'2026-11-30');assert.equal(r[0].time,'10:30');assert.equal(r[0].detail,'공학관 303호');
 assert.equal(summarize('내일 3시 보강입니다.')[0].time,'');
 assert.equal(summarize('휴강')[0].label,'휴강');
});
test('제목이 여러 주제를 포함해도 휴강일과 마감일을 구분하고 일반 지시는 제외',()=>{
 const rows=summarize('마지막 수업은 4월 30일입니다. 4.1(수) / 4.8(수)은 휴강일이며, 4월 17일은 과제 제출 마감일입니다.\n- 마감 기한: 4월 29일 오후 8시까지 제출하세요.','과제 제출 및 휴강 안내',Date.parse('2026-04-01'));
 assert.deepEqual(Array.from(rows,x=>x.label+' '+x.day),['휴강 2026-04-01','휴강 2026-04-08','과제 마감 2026-04-17','과제 마감 2026-04-29']);
 assert.equal(rows[3].time,'20:00');
 assert.equal(summarize('시험 전에 준비물을 확인하세요. 시험지에 답을 적으세요. 시험 응시 유의사항을 보세요.','기말고사 안내').length,0);
 assert.equal(summarize('보고서를 제출한 학생들에게 공지합니다. 자료를 첨부합니다.').length,0);
 assert.equal(summarize('내일 10시 30분까지 시험장 입실입니다.')[0].label,'시험장 입실');
});
test('마감 변경과 괄호 속 휴강을 분리하고 본문에 없는 마감은 제목에서 확인',()=>{
 const split=summarize('마감 시간: 10월 29일(목) 오후 2시까지 (연장) (※10월 23일(금) 휴강)','개인 과제');
 assert.deepEqual(Array.from(split,x=>[x.label,x.day,x.time]),[['과제 기한 연장','2026-10-29','14:00'],['휴강','2026-10-23','']]);
 const [moved]=summarize('초안 제출일: 10/14 18:00까지 → 10/17 20:00까지');
 assert.equal(moved.label,'과제 기한 변경');assert.equal(moved.detail,'초안');assert.equal(moved.day,'2026-10-17');
 const heading='보고서 제출 안내 (마감: 오늘 오후 7시)';
 const [a]=summarize('작성한 파일을 확인하세요.',heading);
 assert.equal(a.day,'2026-10-13');assert.equal(a.time,'19:00');
 assert.equal(summarize('기존 마감은 취소합니다.',heading).length,0);
 assert.equal(summarize('제출기한은 내일 오후 7시입니다. 오늘 10:00까지 마치는 것을 추천합니다.','과제').length,1);
});
test('목록 번호·중복 날짜 표기와 쉼표로 열거한 휴강일 분리',()=>{
 const xs=summarize('2. 10/19(월) 과제: 연습 문제\n-일시: 10월 19일 오후 6시까지\n-일시: 10월 21일 강의 시간\n휴강일: 10/26(월), 10/28(수)','과제 세부 일정');
 assert.deepEqual(Array.from(xs,x=>[x.label,x.day]),[['과제 마감','2026-10-19'],['휴강','2026-10-26'],['휴강','2026-10-28']]);
 assert.equal(summarize('이번 주 금요일 10월 16일(금)까지 과제를 제출하세요.')[0].day,'2026-10-16');
 const survey=summarize('10월 15일 설문 조사가 종료되었습니다. 초안 마감일은 10월 18일 / 발표일은 10월 22일로 확정되었습니다.','보고서 과제 마감일 설문');
 assert.equal(survey.length,1);assert.equal(survey[0].day,'2026-10-18');
});
test('수업 일정은 과제 마감과 구분해서 알림 및 캘린더에 표시',()=>{
 const x=row('보강','자료구조','event',t+25*3600000);
 const r=check([x],{},t);assert.equal(r.events[0].reason,'새 수업 일정');
 assert.match(check([x],r.state,t+3600000).events[0].reason,/수업 일정 24시간/);
 assert.match(exportICS([x],t),/일정 3시간 전/);
});
test('상대 날짜, 한국 시각, 연도 선택',()=>{
 const rows=parse('[알고리즘] 실습 과제 내일 오후 7시 반\n[개론] 강의 영상 모레 09:00\n[교양] 공지 중간시험 장소\n4주차 퀴즈 2026.10.18 (일) 11:50');
 assert.equal(rows.length,4);assert.equal(rows[0].course,'알고리즘');
 assert.equal(minute(rows[0].due),'2026-10-14T19:30');assert.equal(minute(rows[1].attendanceDue),'2026-10-15T09:00');
 assert.equal(rows[2].kind,'notice');assert.equal(rows[3].kind,'quiz');
 assert.equal(minute(rows[3].due),'2026-10-18T11:50');
});
test('게시판 표에서 개인정보 열 제외',()=>{
 const r=parse('12\t새 강의자료\t홍길동\t2026-10-12 09:03\t14')[0];
 assert.equal(r.title,'새 강의자료');assert.equal(r.kind,'board');assert(!JSON.stringify(r).includes('홍길동'));
});
test('출석 마감과 재생 시간 분리',()=>{
 const r=parse('7주차 개념 정리\n시작 10월 1일 오전 00:00 - 마감 10월 20일 오후 11:5937:44\n7주차1차시출석\n완료')[0];
 assert.equal(r.kind,'video');assert.equal(r.duration,'37:44');assert.equal(minute(r.attendanceDue),'2026-10-20T23:59');assert.equal(r.done,true);
});
test('기한 변경과 중복 방지',()=>{
 const a=parse('실습 과제 내일 17:00'),b=parse('실습 과제 모레 20:00');
 let first=check(a,{},t);assert.equal(first.events.length,1);assert.equal(check(a,first.state,t).events.length,0);assert.equal(check(b,first.state,t).events[0].reason,'마감 변경');
});
test('캘린더 내보내기 후 재입력 시 마감 및 알림 보존, 완료·출결 제외·공지 제외',()=>{
 const due=t+48*3600000;
 const text=exportICS([row('실험, 보고서','과학','assignment',due),row('보충','과학','video',due,{required:false}),row('완료','과학','quiz',due,{done:true}),row('휴강','과학','notice',t)],t);
 const s=parseICS(text);assert.equal(s.rows.length,1);assert.equal(s.rows[0].due,due);assert.equal((text.match(/BEGIN:VALARM/g)||[]).length,2);
});
test('종일과 UTC 시각 처리',()=>{
 const s=parseICS('BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:xyz\r\nSUMMARY:quiz\r\nDTSTART:20261014T140000Z\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nSUMMARY:paper\r\nDTSTART;VALUE=DATE:20261014\r\nEND:VEVENT\r\nEND:VCALENDAR');
 assert.equal(minute(s.rows[0].due),'2026-10-14T23:00');assert.equal(minute(s.rows[1].due),'2026-10-14T23:59');
});


ctx.KuAlerts=require('../alerts.js');
ctx.URL=URL;
for(const name of ['matching.js','campus.js','ku-link.js'])vm.runInContext(code(name),ctx);
const {Match,Campus}=ctx;
test('기본 체험 결과는 미완료 영상과 퀴즈, 과제는 캘린더에서 일치',()=>{
 const ex=Match.example(t),result=Match.compare(parse(ex.text),parse(ex.calendar),t);
 assert.equal(result.missing.length,2);assert.equal(result.found.length,1);
 assert.equal(result.missing[0].duration,'37:44');assert.equal(result.skipped.length,1);
});
test('시간 변경은 직접 확인, 과목이 다른 같은 제목은 별도 일정',()=>{
 const a=parse('[수학] 연습문제 내일 20:00\n[경제] 연습문제 내일 20:00');
 const b=parse('[수학] 연습문제 내일 21:00');
 const r=Match.compare(a,b,t);
 assert.equal(r.missing.length,1);assert.equal(r.review.length,1);assert.equal(r.review[0].course,'수학');
});
test('다음 영상의 완료 상태가 앞 영상에 적용되지 않음, 출결 제외는 무알림',()=>{
 const a=parse('첫 영상\n시작 10월 1일 오전 9:00\n마감 10월 20일 오후 11:5922:10\n다음 영상\n시작 10월 1일 오전 9:00 - 마감 10월 14일 오후 11:5930:33\n완료\n참고 영상\n시작 10월 1일 오전 9:00 - 마감 10월 14일 오전 11:5930:33\n출결 대상 아님');
 assert.equal(a.length,3);assert(!a[0].done);assert(a[1].done);assert.equal(a[2].required,false);
 assert.equal(check(a,{},t).events.length,1);
 assert.equal(Match.compare(a,[],t).missing.length,1);
});
test('Canvas 과목 접미사, 날짜 뒤 PM, 분 단위 비교, 실제 iCal 처리',()=>{
 const ref=parseICS('BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:a\r\nSUMMARY:연습문제 [수학]\r\nDTSTART:20261014T145959Z\r\nEND:VEVENT\r\nEND:VCALENDAR').rows;
 const a=parse('[수학] 연습문제 2026.10.14(수) 11:59PM');
 assert.equal(Match.compare(a,ref,t).found.length,1);
 assert.equal(Match.compare(a,parseICS(exportICS(a,t)).rows,t).found.length,1);
});
test('세 학교 공지의 링크, 게시판, 날짜, 고유 번호 확인',()=>{
 const feed=JSON.parse(code('notices.json')),seen=new Set();
 const expected={ku:['ku-grant','ku-study'],hy:['hy-grant'],kh:['kh-general','kh-grant','kh-study']};
 assert.deepEqual(Object.keys(feed.boards).sort(),Object.values(expected).flat().sort());
 for(const school of Object.keys(expected)){
   const {posts,boards}=Campus.extract(feed,school);
   assert.deepEqual(Array.from(boards,([id])=>id).sort(),expected[school]);assert.ok(posts.length>0);
   assert.equal(posts.length,boards.reduce((n,[,b])=>n+b.posts.length,0));
   for(const p of posts){assert(!seen.has(p.id));seen.add(p.id);assert.ok(p.title)}
 }
 assert(!Campus.valid('https://info.korea.ac.kr.example.com/', 'ku'));
 assert(!Campus.valid('javascript:void(0)','hy'));
});
test('이전 피드와 알림 내역의 학과 공지만 제외하고 개인 수업과 학교 공통 알림은 보존',()=>{
 const feed=JSON.parse(code('notices.json'));
 for(const [id,school,url] of [['ku-cs','ku','https://info.korea.ac.kr/'],['ku-cs-grant','ku','https://info.korea.ac.kr/'],['hy-cs','hy','https://software.hanyang.ac.kr/']]){
   const p={id:id+'-1234',title:'이전 공지',date:'2026-01-01',url};
   feed.boards[id]={school,url,posts:[p]};
   assert(!Campus.valid(url,school));
   const {posts,boards}=Campus.extract(feed,school);
   assert(!posts.some(x=>x.id===p.id));
   assert(!boards.some(([k])=>k===id));
 }
 const personal={row:{id:'personal',kind:'board'}},common={row:{id:'ku-study-1234',school:'ku'}};
 const saved={items:[personal.row],events:[personal,common,...['ku-cs','ku-cs-grant','hy-cs'].map(id=>({row:{id:id+'-1234',school:id.slice(0,2)}}))],
  campus:{seen:{'ku-cs':{},'ku-cs-grant':{},'ku-study':{},'hy-cs':{}},words:{ku:['장학']}}};
 const data=Campus.pruneRetired(saved);
 assert.deepEqual(data.events,[personal,common]);assert.deepEqual(data.items,[personal.row]);
 assert.deepEqual(data.campus,{seen:{'ku-study':{}},words:{ku:['장학']}});
});
test('기존 공지와 재수집은 무알림, 선택한 키워드만 새 알림',()=>{
 const state={},feed=JSON.parse(code('notices.json'));
 const {posts,boards}=Campus.extract(feed,'ku');
 const words=['신규장학','현장실습'];
 const run=()=>Campus.detect(state,boards,posts,words);
 assert.equal(run().length,0);
 boards[0][1].checked='2099-10-01T00:00:00Z';
 posts.push({board:boards[0][0],title:'신규 장학 공지',id:'new1'},{board:boards[0][0],title:'다른 소식',id:'new2'});
 assert.equal(run().length,1);assert.equal(run().length,0);
});
const {KuLink}=ctx;
const packet=(items,at=t)=>({type:'ku-reader-1',at,courses:[{id:'312',course:'실습',items}]});
const kuData=()=>({items:[],memory:{}});
test('자료실 일괄 조회는 저장한 글을 건너뛰고, 새 글만 최신순으로 한 번씩 요청',()=>{
 const rows=KuLink.parse(packet([
   {kind:'board',title:'글 1',time:t},{kind:'board',title:'글 2',time:t+60000},
   {kind:'board',title:'글 3',time:t+120000},{kind:'notice',title:'일반 공지',time:t},
   {kind:'assignment',title:'과제',time:t}
 ])).courses[0].items;
 const old=[{...rows[0],kuBody:{text:'저장됨'}},{...rows[1],kuBody:{text:'',files:['첨부.pdf']}}];
 const result=KuLink.planPosts(old,[...rows,rows[2]]);
 assert.equal(result.cached,2);assert.equal(result.queue.length,1);assert.equal(result.queue[0].title,'글 3');
 const refreshed=KuLink.planPosts(old,rows,true);
 assert.deepEqual(Array.from(refreshed.queue,x=>x.title),['글 3','글 2','글 1']);
 old[1].title='이전 제목';assert.equal(KuLink.planPosts(old,rows).queue.length,2);
});
function sync(data,rows,at=t){
 const pack=KuLink.parse(packet(rows,at));
 const summary=KuLink.merge(data,pack.courses[0].items,pack.at);
 const result=check(data.items,data.memory,t);
 data.memory=result.state;
 return {...summary,events:result.events};
}
test('학교 목록 첫 반영은 기준점으로 쓰고 새 글·기한 변경만 감지',()=>{
 const data=kuData();
 const a={kind:'assignment',id:'42',title:'제출 과제',done:false,time:t+48*3600000};
 const b={kind:'board',title:'교안',time:t-600000};
 const c={kind:'notice',id:'7',title:'공지',time:t-600000};
 assert.equal(sync(data,[a,b,c]).events.length,0);
 const second=[{...a,time:t+72*3600000},b,c,{...b,time:t-1000}];
 const change=sync(data,second,t+1000);
 assert.deepEqual(change.events.map(e=>e.reason),['마감 변경','새 게시글']);
 assert.equal(sync(data,second,t+2000).events.length,0);
 assert.equal(sync(data,[a],t).older,1);
 assert.equal(data.items.length,4);
 assert.equal(data.items[0].due,t+72*3600000);
});
test('미시청 마감만 알림, 파일에서 파일 작성자나 점수 등 임의 필드 제거',()=>{
 const data=kuData();
 const a={kind:'video',id:'1',time:t+3600000,title:'1차시',writer:'unknown',score:99,duration:'31:22',done:false};
 const items=[a,{...a,id:'2',done:true},{...a,id:'3',required:false},{...a,id:'4',time:null}];
 const first=sync(data,items);
 assert.equal(first.events.length,1);
 assert.equal(data.items[0].duration,'31:22');
 assert(!('writer' in data.items[0]));assert(!('score' in data.items[0]));
 assert.equal(sync(data,[{...a,done:true}],t+1).events.length,0);
 assert(data.items[0].done);
 assert.equal(data.items.length,4);
});
test('허용된 자료 형식과 날짜만 가져오기',()=>{
 assert.throws(()=>KuLink.parse({}));
 assert.throws(()=>KuLink.parse(packet([{kind:'notice',title:'공지',time:null}])));
 assert.throws(()=>KuLink.parse(packet([{kind:'constructor',title:'다른 형식',time:t}])));
});
function importKu(data,items,more={},at=t){
 const p=packet(items,at);
 Object.assign(p.courses[0],more);
 const {courses}=KuLink.parse(p);
 KuLink.merge(data,courses[0].items,at,courses);
 const result=check(data.items.filter(x=>!x.kuNonVideo),data.memory,t);
 data.memory=result.state;
 return result.events;
}
test('조회에 성공한 빈 게시판은 첫 새 글부터 알림, 접근하지 못한 게시판은 이전 글 무알림',()=>{
 const data=kuData(),post={kind:'board',title:'실습 안내',time:t-1000};
 importKu(data,[],{covered:['board']});
 assert.deepEqual(importKu(data,[post],{},t+1).map(e=>e.reason),['새 게시글']);
 const skipped=kuData();
 importKu(skipped,[],{covered:['notice'],issues:['자료실 확인 불가']});
 assert.equal(importKu(skipped,[post],{},t+1).length,0);
});
test('재조회에서 명확히 구분된 실시간 수업만 숨기고 정상 영상과 다른 과목 기록은 유지',()=>{
 const data=kuData(),base={kind:'video',title:'수업',done:false,time:null};
 importKu(data,[{...base,id:'1'},{...base,id:'2',duration:'31:00'},{...base,id:'3'}]);
 data.items.push({...data.items[0],courseId:'ku/999'});
 importKu(data,[],{covered:['video'],nonVideos:['1','2','not-an-id']},t+1);
 assert.deepEqual(data.items.map(x=>!!x.kuNonVideo),[true,false,false,false]);
});
test('누락된 영상 마감을 채울 때 가짜 변경 알림 방지, 다음 조회에 기한이 누락돼도 기존 시각 유지',()=>{
 const data=kuData(),video={kind:'video',title:'영어 강의',id:'11',done:false,time:null};
 const due=t+30*3600000;
 importKu(data,[video]);
 assert.equal(importKu(data,[{...video,time:due}],{},t+1).length,0);
 assert.equal(importKu(data,[video],{},t+2).length,0);
 assert.equal(data.items[0].attendanceDue,due);
 assert.deepEqual(importKu(data,[{...video,time:due+3600000}],{},t+3).map(e=>e.reason),['출석 기한 변경']);
});
const boardContext=vm.createContext({});
vm.runInContext(code('ku-reader.js'),boardContext);
const {readKuMaterials}=boardContext;
test('일반 목록 재수집은 저장한 본문 유지, 다른 글·파일 입력으로는 본문을 덮어쓰지 않음',()=>{
 const data=kuData(),post={kind:'board',title:'보충자료',time:t-60000};
 sync(data,[post]);
 data.items[0].kuBody={text:'저장된 글',files:['수업.pdf'],at:t};
 const injected={...post,kuBody:{text:'다른 글'}};
 const result=sync(data,[injected,{...injected,time:t-1000}],t+1);
 assert.equal(data.items[0].kuBody.text,'저장된 글');
 assert.equal(data.items[1].kuBody,undefined);
 assert.equal(result.events.length,1);
 assert.equal(result.events[0].row.kuBody,undefined);
});
test('한글 표 제목에 정렬 문구가 붙어도 작성자 없이 제목과 한국 시각만 수집',()=>{
 const raw='No\t제목 정렬\t북마크\t작성자\t등록 일시\t조회수\n3\t실습 자료\t\t작성자정보\t2026-03-05 14:07:30\t92';
 const {items,missed}=readKuMaterials(raw);
 assert.equal(missed,0);
 assert.equal(items[0].time,Date.UTC(2026,2,5,5,7));
 assert.equal(items[0].title,'실습 자료');
 assert(!JSON.stringify(items).includes('작성자정보'));
});
test('누락된 제목과 등록일을 구분하고 잘못된 날짜는 저장하지 않음',()=>{
 const result=readKuMaterials('제목\t등록일시\n첫 글\t2026-12-03 20:01\n\t2026-12-05 01:01\n둘째 글\t2026-02-30 12:00\n세 번째\t날짜 없음');
 assert.equal(result.missed,3);
 assert.match(result.problem,/제목 1건, 등록일 2건/);
 assert.equal(result.items.length,1);
});
test('DOM 표와 두 열 목록이 같은 게시글 식별자로 합쳐지고 재반영은 무알림',()=>{
 const original='주차별 참고자료\t2026-12-10 15:15';
 const table={querySelectorAll:q=>q.includes('thead')?[]:[{cells:['1','주차별 참고자료','','누군가','2026-12-10\u200b 15:15','9'].map(s=>({textContent:s,innerText:s}))}]};
 const docRows=readKuMaterials(table),copy=readKuMaterials(original);
 assert.equal(docRows.items.length,1);
 assert.deepEqual(docRows.items,copy.items);
 const data=kuData();
 assert.equal(importKu(data,docRows.items).length,0);
 assert.equal(importKu(data,copy.items,{},t+1).length,0);
 assert.equal(data.items.length,1);
});
