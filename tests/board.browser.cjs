// Chrome + playwright-core. Only synthetic course data and intercepted requests.
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const root=__dirname+'/../', portal='https://app.example.test', school='https://school.example.test';
const html=body=>({body:'<!doctype html><meta charset="utf-8">'+body,contentType:'text/html; charset=utf-8'});
const articles=['강의실 변경','강의 자료'];
function table(){
  const rows=articles.map((title,i)=>
    '<tr><td>1</td><td><div><span onclick="openArticle('+i+')">'+title+'</span></div></td>'+
    '<td></td><td>PRIVATE_AUTHOR</td><td>2026-06-01 09:0'+i+'</td><td>50</td></tr>').join('');
  return '<ul>전체 게시판<li onclick="this.after(document.querySelector(\'template\').content.cloneNode(true));this.remove()"><span>강의자료실</span></li></ul>'+
    '<template><table><thead><tr><th>No</th><th>제목</th><th>북마크</th><th>작성자</th><th>등록일시</th><th>조회수</th></tr></thead><tbody>'+rows+'</tbody></table></template>'+
    '<script>function openArticle(i){fetch("/view/"+i);document.body.innerHTML=document.querySelector("#post"+i).innerHTML}</script>'+
    articles.map((title,i)=>'<template id="post'+i+'"><div><span>'+title+'</span><span>PRIVATE_AUTHOR</span></div>'+
      (i?'<div><div>첨부파일</div><div><div><span>슬라이드.pdf</span><i></i></div><div><span>연습.zip</span></div></div></div>':'')+
      '<div class="k-editor-content"><div class="ProseMirror" contenteditable="false">'+
      (i?'<p><br></p>':'<p>내일 <b>오전</b> 10시 수업은 새 강의실인 302호로 변경합니다. &lt;b&gt;확인&lt;/b&gt;</p><p>과제 제출은 모레 오후 6시까지입니다.</p>')+
      '</div></div><div class="ProseMirror" contenteditable="true">PRIVATE_COMMENT</div><div>목록으로 돌아가기</div></template>').join('');
}
(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try{
    const ctx=await browser.newContext({serviceWorkers:'block',locale:'ko-KR'});
    const bad=[],views=[];
    ctx.on('page',p=>p.on('pageerror',e=>bad.push(e.message)));
    await ctx.route('**/*',route=>{
      const u=new URL(route.request().url()),path=u.pathname;
      if(u.origin===portal&&/^\/class-alert\/[\w.-]*$/.test(path)){
        const name=path.split('/').pop()||'index.html';
        const body=fs.readFileSync(root+name,'utf8').replaceAll('https://mylms.korea.ac.kr',school).replaceAll('https://james06shin.github.io',portal);
        const type={js:'application/javascript',css:'text/css',json:'application/json',html:'text/html'}[name.split('.').pop()];
        return route.fulfill({body,contentType:type+'; charset=utf-8'});
      }
      if(u.hostname==='raw.githubusercontent.com')return route.fulfill({json:JSON.parse(fs.readFileSync(root+'notices.json','utf8'))});
      if(u.origin===school){
        if(path==='/')return route.fulfill(html('<a id="mark">확인</a>'));
        if(path==='/api/v1/courses')return route.fulfill({json:[{id:11,name:'자료구조'}]});
        if(path.startsWith('/api/v1/'))return route.fulfill({json:[]});
        if(path.startsWith('/courses/11/external_tools/'))return route.fulfill(html('<iframe id="tool_content" src="/tool/'+path.at(-1)+'"></iframe>'));
        if(path==='/tool/1')return route.fulfill(html('학습요소가 없습니다'));
        if(path==='/tool/5')return route.fulfill(html(table()));
        if(path.startsWith('/view/')){views.push(path);return route.fulfill({body:'ok'})}
      }
      bad.push(u.href);return route.abort();
    });
    const setup=await ctx.newPage();
    await setup.goto(portal+'/class-alert/');
    await setup.locator('[data-act=kuGuide]:visible').first().click();
    const href=await setup.locator('#kuMark').getAttribute('href');
    assert.ok(href.startsWith('javascript:')&&!href.includes('mylms.korea.ac.kr'));
    const lms=await ctx.newPage();await lms.goto(school);
    await lms.locator('#mark').evaluate((a,url)=>a.href=url,href);
    await lms.locator('#mark').click();
    const opened=lms.waitForEvent('popup');
    await lms.getByRole('button',{name:'수업 알림에서 확인'}).click({timeout:15000});
    let page=await opened;page.setDefaultTimeout(10000);
    const act=name=>page.locator('[data-act="'+name+'"]:visible').first().click();
    const open=i=>page.locator('[data-act=kuPost]').filter({hasText:articles[i]}).click();
    await act('kuCommit');await open(0);
    assert.deepEqual(views,[]);
    await act('kuRead');await page.getByText(/저장된 본문/).waitFor();
    const text=await page.locator('.kuText').innerText();
    assert(text.includes('302호')&&text.includes('<b>확인</b>'));
    assert.equal(await page.locator('.kuText b').count(),0);
    assert.deepEqual(await page.locator('.insight strong').allTextContents(),['강의실 변경','과제 마감']);
    await act('briefEdit');
    assert.equal(await page.locator('.briefReview input[type=date]').inputValue(),'2026-06-02');
    assert.equal(await page.locator('.briefReview input[type=time]').inputValue(),'10:00');
    await act('briefSave');await page.locator('.briefSuccess').waitFor();
    await act('briefOriginal');
    assert(!/PRIVATE_/.test(await page.locator('#modal').innerText()));
    await act('close');await open(0);
    assert.equal(await page.locator('.kuText').innerText(),text);
    assert.deepEqual(views,['/view/0']);
    await act('close');
    const again=lms.waitForEvent('popup');
    await lms.getByRole('button',{name:'수업 알림에서 확인'}).click();
    page=await again;page.setDefaultTimeout(14000);
    assert.match(await page.locator('#kuAuto').innerText(),/1건/);
    await act('kuAuto');
    await page.locator('#kuHub progress[value="1"]').waitFor();
    assert.deepEqual(views,['/view/0','/view/1']);
    assert.match(await page.locator('.kuDigest').innerText(),/2개.*2건/);
    await act('kuDigest');
    assert.equal(await page.locator('.kuDigestRow').count(),2);
    assert.match(await page.locator('.kuDigestRow').last().innerText(),/슬라이드\.pdf/);
    await act('close');await open(1);
    await page.locator('.kuFiles').waitFor();
    assert.deepEqual(await page.locator('.kuFiles li').allTextContents(),['슬라이드.pdf','연습.zip']);
    assert.match(await page.locator('.kuText').innerText(),/첨부파일만/);
    if(process.env.KU_TEST_SHOT)await page.screenshot({path:process.env.KU_TEST_SHOT});
    await page.reload();await page.locator('[data-view="tasks"]').click();
    await open(0);assert.equal(await page.locator('.kuText').innerText(),text);
    assert.equal(await page.locator('[data-act=kuRead]').count(),0);
    await act('briefEdit');await act('briefSave');
    assert.match(await page.locator('.briefSuccess').innerText(),/이미 등록/);
    await act('briefTasks');
    assert.equal(await page.locator('.entry.event').count(),1);
    assert.deepEqual(views,['/view/0','/view/1']);
    assert.deepEqual(bad,[]);
    console.log('PASS: v4 single and batch reads, safe text, files, local cache, summary, event review and deduplication');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
