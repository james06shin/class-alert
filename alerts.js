// Browser + Node. Input timestamps are Unix milliseconds. A missing item does
// not mean it was completed (e.g. a board page could have failed to load).
(function (root) {
  "use strict";
  const types = {assignment:"과제", quiz:"퀴즈", video:"주차학습", event:"수업", board:"게시판", notice:"공지"};
  const hours = 3600000;
  const keyOf = x => JSON.stringify([x.courseId, x.kind, x.boardId ?? "", x.id]);
  const dueOf = x => (x.kind === 'video' ? x.attendanceDue : x.due) ?? null;
  const isPost = x => x.kind === 'notice' || x.kind === 'board';
  const formatTime = t => {
    if (!Number.isFinite(t)) return "기한 미정";
    const d = new Date(t + 9*hours);
    const two = n => String(n).padStart(2,"0");
    return (d.getUTCMonth()+1) + "월 " + d.getUTCDate()+"일 "+two(d.getUTCHours())+":"+two(d.getUTCMinutes());
  };
  function reminder(x, now, due) {
    if (isPost(x) || due === null || due <= now || x.done === true || x.required === false || x.start > now) return null;
    const left = due - now;
    if (left <= 3 * hours) return 3;
    if (left <= 24 * hours) return 24;
    return null;
  }
  function check(rows, prev, now = Date.now()) {
    const state = {...(prev || {})}, events = [];
    for (const row of rows) {
      if (!row.courseId || !row.id || !Object.hasOwn(types,row.kind) ||
        (row.kind === "board" && !row.boardId)) throw Error("항목 식별 정보가 필요해요.");
      const id = keyOf(row), old = state[id], due = dueOf(row);
      if (due !== null && !Number.isFinite(due)) throw Error("잘못된 마감 시각");
      const changed = old && old.due !== due;
      const sent = changed ? [] : [...(old?.sent || [])];
      const window = reminder(row, now, due);
      let reason = "";
      if (prev && !old && (isPost(row) || (row.done !== true && row.required !== false && (due === null || due > now)))) {
        reason = ({board:"새 게시글",notice:"새 공지",video:"새 영상",assignment:"새 과제",quiz:"새 퀴즈",event:"새 수업 일정"})[row.kind];
      } else if (changed && !isPost(row) && row.done !== true && row.required !== false) {
        reason = row.kind==="video" ? "출석 기한 변경" : row.kind==="event" ? "일정 변경" : "마감 변경";
      }
      if (window && !sent.includes(window)) {
        if (!reason) reason = (row.kind==="video" ? "출석 마감" : row.kind==="event" ? "수업 일정" : "마감") + " " + window + "시간 이내";
        sent.push(window);
      }
      state[id] = {due, sent};
      if (reason) events.push({id, reason, row, at:now, previousDue:old?.due});
    }
    return {state,events};
  }
  function detail(x) {
    if (isPost(x)) return (x.board || "과목 공지") + " · " + formatTime(x.posted);
    const parts = [];
    if (x.kind==="video") {
      if (x.duration) parts.push("영상 " + x.duration);
      parts.push((x.required===false ? "시청 기한 " : "출석 마감 ") + formatTime(dueOf(x)));
      if (x.close && x.close!==dueOf(x)) parts.push("열람 종료 " + formatTime(x.close));
    } else parts.push((x.kind==="event" ? "일시 " : "마감 ") + formatTime(dueOf(x)));
    if (x.done == null) parts.push("상태 확인 필요");
    return parts.join(" · ");
  }
  function discord(event) {
    const x=event.row;
    const from = event.previousDue && event.previousDue!==dueOf(x) ? "이전 기한 " + formatTime(event.previousDue) + "\n" : "";
    const content = "["+event.reason+"] "+x.course+"\n"+x.title+"\n"+from+detail(x);
    return {content:content.slice(0,1900),allowed_mentions:{parse:[]}};
  }
  const api={types,keyOf,dueOf,isPost,formatTime,check,detail,discord};
  if (typeof module!=="undefined" && module.exports) module.exports=api;
  else root.KuAlerts=api;
})(globalThis);
