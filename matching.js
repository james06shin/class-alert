(function(root){
'use strict';
const due=x=>x.attendanceDue??x.due;
const norm=s=>s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
const anyCourse=x=>['내 수업','내 캘린더',''].includes(x.course);
const sameCourse=(a,b)=>anyCourse(a)||anyCourse(b)||norm(a.course)===norm(b.course);
const sameMinute=(a,b)=>Math.floor(due(a)/60000)===Math.floor(due(b)/60000);
const signature=x=>norm(x.course)+'|'+norm(x.title)+'|'+due(x);
function compare(rows,calendar,now=Date.now()){
  const candidates=new Map(), found=[], review=[], missing=[], skipped=[];
  for(const x of rows){
    if(x.done||x.required===false||!(due(x)>now)){skipped.push(x);continue}
    candidates.set(signature(x),x);
  }
  const refs=calendar.filter(x=>Number.isFinite(due(x)));
  for(const x of candidates.values()){
    const same=refs.filter(y=>norm(x.title)===norm(y.title)&&sameCourse(x,y));
    if(same.some(y=>sameMinute(x,y))){found.push(x);continue}
    const similar=refs.find(y=>sameMinute(x,y)&&sameCourse(x,y)&&
      (norm(y.title).includes(norm(x.title))||norm(x.title).includes(norm(y.title))));
    if(same.length||similar){
      const reason=same.length?'같은 제목 · 기존 마감 '+KuAlerts.formatTime(due(same[0])):'같은 시각 · 비슷한 제목 '+similar.title;
      review.push({...x,reason});
    }else missing.push(x);
  }
  missing.sort((a,b)=>due(a)-due(b));
  return {missing,review,found,skipped};
}
function example(now=Date.now()){
  const fmt=t=>Plan.minute(t).replace('T',' ');
  const soon=fmt(now+2*3600000),tomorrow=fmt(now+20*3600000),next=fmt(now+49*3600000);
  return {
    text:'[자료구조] 7주차 그래프 탐색\n시작 '+fmt(now-86400000)+' - 마감 '+soon+'37:44\n7주차1차시출석\n미완료\n'+
      '[운영체제] 프로세스 과제 '+tomorrow+'\n[알고리즘] 정렬 퀴즈 '+next+'\n[선형대수] 강의 영상 '+tomorrow+' 시청 완료',
    calendar:'[운영체제] 프로세스 과제 '+tomorrow
  };
}
root.Match={compare,example};
})(globalThis);
