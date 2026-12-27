// A synthetic v4 MessageChannel, with no access to a real LMS or user profile.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict'),fs=require('node:fs');
const root=__dirname+'/../',portal='https://app.example.test',school='https://school.example.test';
function fakeReader(){
  const courses=[15,15,15,3].map((n,i)=>({id:String(i+1),course:'테스트 과목 '+(i+1),
    items:Array.from({length:n},(_,j)=>({kind:'board',title:'자료 '+(i*15+j),time:Date.UTC(2026,10,1,0,i*15+j)})),
    covered:['board']}));
  let fail=true;
  window.reads=[];
  window.addEventListener('message',e=>{
    if(e.data!=='ku-ready-1'||e.origin!=='https://app.example.test')return;
    const {port1,port2}=new MessageChannel();
    port1.onmessage=({data:q})=>{
      if(q.type!=='post')return;
      window.reads.push(q.title);
      const result={type:'post',n:q.n};
      if(fail&&q.title==='자료 31'){fail=false;result.error='테스트 오류'}
      else result.detail={text:'내일 오전 10시 수업은 휴강입니다. <i>예시</i>',files:[]};
      setTimeout(()=>port1.postMessage(result),15);
    };
    e.source.postMessage({type:'ku-reader-1',reader:4,at:Date.now(),courses},e.origin,[port2]);
  });
  document.querySelector('button').onclick=()=>window.open('https://app.example.test/class-alert/#ku-review');
}
(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try{
    const bad=[];
    async function fresh(){
      const ctx=await browser.newContext({serviceWorkers:'block',locale:'ko-KR'});
      ctx.on('page',page=>page.on('pageerror',e=>bad.push(e.message)));
      await ctx.route('**/*',route=>{
        const u=new URL(route.request().url());
        if(u.origin===school)return route.fulfill({contentType:'text/html; charset=utf-8',body:'<button>확인</button><script>('+fakeReader.toString()+')()</script>'});
        if(u.hostname==='raw.githubusercontent.com')return route.fulfill({json:JSON.parse(fs.readFileSync(root+'notices.json','utf8'))});
        if(u.origin===portal&&/^\/class-alert\/[\w.-]*$/.test(u.pathname)){
          const name=u.pathname.split('/').pop()||'index.html';
          const body=fs.readFileSync(root+name,'utf8').replaceAll('https://mylms.korea.ac.kr',school);
          const type={js:'application/javascript',css:'text/css',json:'application/json',html:'text/html'}[name.split('.').pop()];
          return route.fulfill({body,contentType:type+'; charset=utf-8'});
        }
        bad.push(u.href);return route.abort();
      });
      return ctx.newPage();
    }
    const lms=await fresh();await lms.goto(school);
    const connect=async()=>{
      const popup=lms.waitForEvent('popup');
      await lms.locator('button').click();
      const page=await popup;page.setDefaultTimeout(8000);
      await page.locator('[data-course="3"]').uncheck();
      return page;
    };
    const reads=()=>lms.evaluate(()=>window.reads);
    const page=await connect();
    const act=name=>page.locator('[data-act="'+name+'"]:visible').first().click();
    await page.setViewportSize({width:390,height:850});
    assert.match(await page.locator('#kuAuto').innerText(),/45건/);
    assert.deepEqual(await reads(),[]);
    if(process.env.BATCH_SHOT)await page.screenshot({path:process.env.BATCH_SHOT+'-review.png'});
    await act('kuAuto');
    await page.locator('#kuHub progress[value="1"]').waitFor();
    await act('kuStop');
    await page.locator('[data-act=kuRetry]').waitFor();
    assert.deepEqual(await reads(),['자료 44']);
    await act('kuRetry');
    await page.locator('#kuHub progress[value="44"]').waitFor({timeout:50000});
    assert.match(await page.locator('#kuHub').innerText(),/실패 1건/);
    assert.equal((await reads()).length,45);
    await act('kuRetry');
    await page.locator('#kuHub progress[value="1"]').waitFor();
    const history=await reads();
    assert.equal(history.length,46);assert.equal(new Set(history).size,45);
    assert.equal(history.at(-1),'자료 31');
    assert.match(await page.locator('.kuDigest').innerText(),/45개.*45건/);
    if(process.env.BATCH_SHOT)await page.screenshot({path:process.env.BATCH_SHOT+'-result.png'});
    await act('kuDigest');assert.equal(await page.locator('.kuDigestRow').count(),45);
    await act('kuDigestPost');assert.match(await page.locator('.kuText').innerText(),/휴강/);
    assert.equal(await page.locator('.kuText i').count(),0);
    const same=await connect();
    assert.equal(await same.locator('#kuAuto').isVisible(),false);
    await same.locator('#kuRefresh').check();
    assert.match(await same.locator('#kuAuto').innerText(),/45건/);
    await same.locator('#kuRefresh').uncheck();
    await same.locator('#kuCommit').click();
    assert.deepEqual(await reads(),history);
    assert.match(await same.locator('.kuDigest').innerText(),/45개/);
    const other=await fresh();
    await other.goto(portal+'/class-alert/');
    await other.locator('[data-view=tasks]').click();
    assert.equal(await other.locator('.kuDigest,.entry').count(),0);
    assert(!/테스트 과목|예시<\/i>/.test(await other.locator('body').innerText()));
    assert.deepEqual(bad,[]);
    console.log('PASS: 45 selected, 3 excluded, stop/resume, retry only one failure, summaries, cache, separate profile');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
