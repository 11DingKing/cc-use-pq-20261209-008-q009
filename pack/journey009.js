import assert from 'node:assert/strict';
import { mkdtemp,rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { start } from '../serve.js';
import { bundle } from './bundle.js';
import { observe,browserStart,viewport,network } from './monitor.js';

// 练习 009：三项声明月度合订、单篇更正后的重发语义、
// 另一篇待复核时的全册闸门，以及冷移动首屏脚本 4 KiB 预算。
const BOOK='BRIEF-2026-12';
const BUDGET=4096;
const BUDGET_PHASES=['home','compIndex','compV1','compV2','compV1Recheck','guardPublic','compV3'];

async function getJson(url) {
  const response=await fetch(url);
  return {status:response.status,body:await response.json()};
}
async function postJson(url,payload) {
  const response=await fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload)});
  return {status:response.status,body:await response.json()};
}
async function waitCompilation(page) {
  await page.locator('body[data-ready="compilation"]').waitFor();
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(resolve)));
}
const pinOf=view=>view.current.items.map(item=>[item.id,item.release]);
const ratesOf=view=>view.current.items.map(item=>item.perMille);

// 用真实办理链路把 RESPONSE、TRIAL 补成正式刊发，使台内有三项可合订声明。
function seedThree(station,mode) {
  let serial=0;
  const request=()=>'J009-'+mode.toUpperCase()+'-'+(++serial);
  const act=(id,verb,extra={})=>{
    const detail=station.office.statement(id);
    const actor={propose:'YAN',review:'ZHOU',publish:'LU',reopen:'YAN'}[verb];
    return station.office.action(id,verb,{actor,request:request(),expected:detail.statement.version,
      fingerprint:detail.facts.fingerprint,note:'009 场景办理',...extra});
  };
  station.office.record({actor:'LIN',request:request(),site:'WEST',metric:'inspected',period:'2026-11',
    revision:1,numerator:7,denominator:10,document:'WEST-INSPECTED-2026-11',summary:'西城验收补齐'});
  act('RESPONSE','propose');
  act('RESPONSE','review',{verdict:'approve'});
  act('RESPONSE','publish');
  act('TRIAL','propose');
  act('TRIAL','review',{verdict:'approve'});
  act('TRIAL','publish');
  return request;
}

async function journey(browser,folder,directory,mode) {
  const station=await start({port:0,file:join(folder,mode+'-009.sqlite'),directory,
    clock:()=>new Date('2026-12-09T08:00:00.000Z')});
  let probe=null;
  try {
    const request=seedThree(station,mode);
    const act=(id,verb,extra={})=>{
      const detail=station.office.statement(id);
      const actor={edit:'YAN',propose:'YAN',review:'ZHOU',publish:'LU',reopen:'YAN'}[verb];
      return station.office.action(id,verb,{actor,request:request(),expected:detail.statement.version,
        fingerprint:detail.facts.fingerprint,note:'009 恢复核校',...extra});
    };
    const origin=station.origin;
    const suffix=mode==='full'?'?mode=full':'';
    probe=await observe(browser);
    const {page}=probe;
    const phases={};
    const facts={};
    // —— 冷启动公开目录：三项普通声明首屏可读，脚本累计传输受限 ——
    await page.goto(origin+'/'+suffix);
    await probe.ready('directory');
    phases.home=await probe.stats();
    const fold=await page.evaluate(()=>{
      const rect=node=>node?node.getBoundingClientRect():null;
      return {
        h2Bottom:rect(document.querySelector('main h2'))?.bottom??null,
        firstLinkTop:rect(document.querySelector('.release-list li h3 a'))?.top??null,
        title:document.querySelector('.release-list li h3 a')?.textContent??null,
      };
    });
    assert.ok(fold.h2Bottom>0&&fold.h2Bottom<viewport.height,`目录标题不在首屏 ${JSON.stringify(fold)}`);
    assert.ok(fold.firstLinkTop!==null&&fold.firstLinkTop<viewport.height,'首条声明不在首屏');
    assert.equal(phases.home.overflow,false,'首页出现横向溢出');
    if(mode==='split') assert.ok(phases.home.bytes<=BUDGET,`冷目录脚本传输 ${phases.home.bytes} > ${BUDGET}`);
    await page.getByRole('link',{name:'服务工单按期答复'}).waitFor();
    await page.getByRole('link',{name:'试点验收质量'}).waitFor();

    // —— 在编辑工作台办理第一版合订（全部通过界面） ——
    await page.goto(origin+'/office'+suffix);
    await probe.ready('queue');
    await page.getByRole('button',{name:'合订简报'}).click();
    await probe.ready('bind');
    phases.bind=await probe.stats();
    await page.getByLabel('合订篇目 1').selectOption('RECYCLE@1');
    await page.getByLabel('合订篇目 2').selectOption('RESPONSE@1');
    await page.getByLabel('合订篇目 3').selectOption('TRIAL@1');
    await page.getByRole('button',{name:'校验合订篇目'}).click();
    await page.locator('#bind-plan[data-valid="true"]').waitFor();
    await page.locator('#bind-plan').getByText('校验通过').waitFor();
    await page.getByRole('button',{name:'签发合订第 1 版'}).click();
    await page.getByRole('button',{name:'重发合订 '+BOOK}).waitFor();

    const v1=await getJson(origin+'/api/compilations/'+BOOK);
    assert.equal(v1.status,200);
    facts.v1Pins=pinOf(v1.body);
    assert.deepEqual(facts.v1Pins,[['RECYCLE',1],['RESPONSE',1],['TRIAL',1]]);
    facts.v1Rates=ratesOf(v1.body);
    assert.deepEqual(facts.v1Rates,[760,783,800]);

    // —— 读者地址：第一版合订页在 Chromium 中直接可读，材料表齐全 ——
    await page.goto(origin+'/compilations'+suffix);
    await page.locator('body[data-ready="compilations"]').waitFor();
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(resolve)));
    phases.compIndex=await probe.stats();
    if(mode==='split') assert.ok(phases.compIndex.bytes<=BUDGET,`合订索引脚本 ${phases.compIndex.bytes}`);
    await page.getByRole('link',{name:/品牌声明月度合订/}).first().waitFor();

    await page.goto(origin+'/compilations/'+BOOK+'/1'+suffix);
    await waitCompilation(page);
    phases.compV1=await probe.stats();
    if(mode==='split') assert.ok(phases.compV1.bytes<=BUDGET,`v1 合订脚本传输 ${phases.compV1.bytes} > ${BUDGET}`);
    await page.locator('.compilation-sheet[data-version="1"]').waitFor();
    assert.equal(await page.locator('[data-article="RECYCLE"] .pin-number').textContent(),'1');
    assert.equal(await page.locator('[data-article="RESPONSE"] .pin-number').textContent(),'1');
    assert.equal(await page.locator('[data-article="TRIAL"] .pin-number').textContent(),'1');
    for(const [id,rate,rows] of [['RECYCLE','76.0%',4],['RESPONSE','78.3%',2],['TRIAL','80.0%',3]]) {
      const card=page.locator('[data-article="'+id+'"]');
      await card.getByText(rate,{exact:false}).first().waitFor();
      assert.equal(await card.locator('table tbody tr').count(),rows,id+' 来源行数');
      const titleBox=await card.locator('h3 a').boundingBox();
      assert.ok(titleBox&&titleBox.width>0&&titleBox.height>0,id+' 篇标题未渲染');
    }
    // 合订页首屏必须能读到简报标题与第一篇真正收录的刊发号
    const compFold=await page.evaluate(()=>{
      const box=node=>{const r=node?.getBoundingClientRect();return r?{top:Math.round(r.top),bottom:Math.round(r.bottom)}:null;};
      return {h2:box(document.querySelector('.compilation-sheet h2')),
        firstPin:box(document.querySelector('[data-article="RECYCLE"] .pin-number')),
        docWidth:document.documentElement.scrollWidth,innerWidth};
    });
    assert.ok(compFold.h2&&compFold.h2.top<viewport.height,'合订标题不在首屏 '+JSON.stringify(compFold));
    assert.ok(compFold.firstPin&&compFold.firstPin.bottom<=viewport.height,'第一篇刊发号不在首屏 '+JSON.stringify(compFold));
    assert.equal(compFold.docWidth,compFold.innerWidth,'合订页存在横向溢出 '+JSON.stringify(compFold));
    assert.match(await page.locator('[data-article="RECYCLE"] a[href^="/public/RECYCLE/1"]').first().getAttribute('href'),
      /^\/public\/RECYCLE\/1/);
    assert.equal(phases.compV1.overflow,false,'v1 合订页横向溢出');

    // —— 单篇（RECYCLE）数据更正，经台内重新审校刊发 ——
    await page.goto(origin+'/'+suffix);
    await probe.ready('directory');
    await page.getByRole('link',{name:'两处网点的包装回收表现'}).click();
    await probe.ready('statement');
    assert.equal(await page.locator('.measure strong').textContent(),'76.0%');
    await page.getByRole('link',{name:'编辑工作台'}).click();
    await probe.ready('queue');
    await page.getByRole('button',{name:'来源台账'}).click();
    await probe.ready('source');
    await page.getByRole('spinbutton',{name:'分子',exact:true}).fill('4');
    await page.getByRole('textbox',{name:'采集说明'}).fill('实际账目更正 · 009 单篇核对');
    await page.getByRole('button',{name:'收录此版'}).click();
    await page.getByText('已收录 · 当前版 2').waitFor();
    await page.getByRole('button',{name:'待办声明'}).click();
    await probe.ready('queue');
    await page.getByRole('button',{name:'RECYCLE',exact:true}).click();
    await probe.ready('review');
    await page.getByRole('textbox',{name:'处理说明'}).fill('更新采集');
    await page.getByRole('button',{name:'开启修订'}).click();
    await page.getByRole('button',{name:'送审'}).waitFor();
    await page.getByRole('textbox',{name:'处理说明'}).fill('送审更正');
    await page.getByRole('button',{name:'送审'}).click();
    await page.getByRole('button',{name:'记录审校'}).waitFor();
    await page.getByRole('textbox',{name:'处理说明'}).fill('同口径数据核对');
    await page.getByRole('button',{name:'记录审校'}).click();
    await page.getByRole('button',{name:'正式刊发'}).waitFor();
    await page.getByRole('textbox',{name:'处理说明'}).fill('刊发修改稿');
    await page.getByRole('button',{name:'正式刊发'}).click();
    await page.getByRole('link',{name:'2',exact:true}).waitFor();

    // 核对：只有 RECYCLE 变了，两篇无关刊发原号原事实不动
    facts.oldRecycle=(await getJson(origin+'/api/public/RECYCLE/1')).body;
    facts.newRecycle=(await getJson(origin+'/api/public/RECYCLE/2')).body;
    facts.respUnchanged=(await getJson(origin+'/api/public/RESPONSE/1')).body;
    facts.trialUnchanged=(await getJson(origin+'/api/public/TRIAL/1')).body;
    facts.diff=(await getJson(origin+'/api/compare/RECYCLE?prior=1&next=2')).body;
    assert.equal(facts.oldRecycle.packet.numbers.current.perMille,760);
    assert.equal(facts.newRecycle.packet.numbers.current.perMille,720);
    assert.equal(facts.oldRecycle.status,'superseded');
    assert.equal(facts.newRecycle.status,'current');
    assert.equal(facts.respUnchanged.status,'current');
    assert.equal(facts.respUnchanged.packet.numbers.current.numerator,47);
    assert.equal(facts.trialUnchanged.status,'current');
    assert.equal(facts.trialUnchanged.packet.numbers.current.numerator,16);
    assert.equal(facts.diff.change,-40);
    assert.equal(facts.diff.revisions.length,1);
    assert.equal(facts.diff.revisions[0].later.revision,2);

    // —— 编辑重发本期合订：RECYCLE 换 2，另两篇保留原号 1 ——
    await page.goto(origin+'/office'+suffix);
    await probe.ready('queue');
    await page.getByRole('button',{name:'合订简报'}).click();
    await probe.ready('bind');
    await page.getByRole('button',{name:'重发合订 '+BOOK}).click();
    assert.equal(await page.getByLabel('合订篇目 1').inputValue(),'RECYCLE@1');
    assert.equal(await page.getByLabel('合订篇目 2').inputValue(),'RESPONSE@1');
    assert.equal(await page.getByLabel('合订篇目 3').inputValue(),'TRIAL@1');
    await page.getByLabel('合订篇目 1').selectOption('RECYCLE@2');
    await page.getByRole('button',{name:'校验合订篇目'}).click();
    await page.locator('#bind-plan[data-valid="true"]').waitFor();
    await page.locator('#bind-plan').getByText('72.0%').first().waitFor();
    await page.getByRole('button',{name:'重发合订第 2 版'}).click();
    await page.getByText('2 个版本（最新第 2 版）').waitFor();
    facts.v2=await getJson(origin+'/api/compilations/'+BOOK);
    assert.deepEqual(pinOf(facts.v2.body),[['RECYCLE',2],['RESPONSE',1],['TRIAL',1]]);
    assert.deepEqual(ratesOf(facts.v2.body),[720,783,800]);

    // —— 回查新版合订各篇 ——
    await page.goto(origin+'/compilations/'+BOOK+suffix);
    await waitCompilation(page);
    phases.compV2=await probe.stats();
    if(mode==='split') assert.ok(phases.compV2.bytes<=BUDGET,`v2 合订脚本传输 ${phases.compV2.bytes} > ${BUDGET}`);
    await page.locator('.compilation-sheet[data-version="2"]').waitFor();
    await page.getByText('当前有效合订 · 第 2 版').waitFor();
    assert.equal(await page.locator('[data-article="RECYCLE"] .pin-number').textContent(),'2');
    assert.equal(await page.locator('[data-article="RESPONSE"] .pin-number').textContent(),'1');
    assert.equal(await page.locator('[data-article="TRIAL"] .pin-number').textContent(),'1');
    await page.locator('[data-article="RECYCLE"]').getByText('72.0%').first().waitFor();
    await page.locator('[data-article="RECYCLE"] .status.current',{hasText:'当前有效刊发'}).waitFor();
    assert.equal(await page.locator('[data-article="RECYCLE"] table tbody tr').count(),4);
    assert.ok(await page.locator('[data-article="RECYCLE"] tbody').innerText().then(t=>t.includes('EAST-REUSE-2026-11')&&t.includes('4')));
    await page.locator('nav.comp-versions').getByRole('link',{name:'第 1 版'}).first().waitFor();
    assert.equal(phases.compV2.overflow,false,'v2 合订页横向溢出');

    // —— 回查旧版合订：仍是当时 76.0% 与刊发 1，并标注被替代 ——
    await page.goto(origin+'/compilations/'+BOOK+'/1'+suffix);
    await waitCompilation(page);
    phases.compV1Recheck=await probe.stats();
    if(mode==='split') assert.ok(phases.compV1Recheck.bytes<=BUDGET,`旧版合订脚本 ${phases.compV1Recheck.bytes}`);
    await page.locator('.compilation-sheet[data-version="1"]').waitFor();
    await page.getByText('历史合订 · 第 1 版（最新为第 2 版）').waitFor();
    assert.equal(await page.locator('[data-article="RECYCLE"] .pin-number').textContent(),'1');
    await page.locator('[data-article="RECYCLE"]').getByText('76.0%').first().waitFor();
    await page.locator('[data-article="RECYCLE"] .status.superseded',{hasText:'已由新版替代'}).waitFor();
    const driftHref=await page.locator('[data-article="RECYCLE"] a[href*="/public/RECYCLE/2"]').first().getAttribute('href');
    assert.match(driftHref,/^\/public\/RECYCLE\/2/);
    const recycleV1Rows=await page.evaluate(()=>[...document.querySelectorAll('[data-article="RECYCLE"] tbody tr')].map(tr=>
      [...tr.querySelectorAll('td')].map(td=>td.textContent.trim())));
    const eastNov=recycleV1Rows.find(cells=>cells[2]==='EAST-REUSE-2026-11'&&cells[1]==='2026-11');
    assert.deepEqual(eastNov,['东岸中心','2026-11','EAST-REUSE-2026-11','1','8','20',eastNov[6]]);
    // 另外两篇在旧版中仍是原号原比率
    assert.equal(await page.locator('[data-article="RESPONSE"] .pin-number').textContent(),'1');
    await page.locator('[data-article="RESPONSE"]').getByText('78.3%').first().waitFor();
    assert.equal(await page.locator('[data-article="TRIAL"] .pin-number').textContent(),'1');
    await page.locator('[data-article="TRIAL"]').getByText('80.0%').first().waitFor();

    // —— 护栏：另一篇 RESPONSE 的证据后来更新但未重新刊发 ——
    const staleSource=await postJson(origin+'/api/sources',{actor:'LIN',request:request(),
      site:'EAST',metric:'resolved',period:'2026-11',revision:2,numerator:16,denominator:20,
      document:'EAST-RESOLVED-2026-11',summary:'工单数据更正 · 009 护栏'});
    assert.equal(staleSource.status,200);
    assert.equal(staleSource.body.current,2);
    facts.respStaleStatus=(await getJson(origin+'/api/public/RESPONSE/1')).body.status;
    assert.equal(facts.respStaleStatus,'recheck');

    // 界面尝试带着问题版本重发第 3 版：预览阻断 + 签发被服务端拒绝
    await page.goto(origin+'/office'+suffix);
    await probe.ready('queue');
    await page.getByRole('button',{name:'合订简报'}).click();
    await probe.ready('bind');
    await page.getByRole('button',{name:'重发合订 '+BOOK}).click();
    assert.equal(await page.getByLabel('合订篇目 2').inputValue(),'RESPONSE@1');
    await page.getByRole('button',{name:'校验合订篇目'}).click();
    await page.locator('#bind-plan[data-valid="false"]').waitFor();
    await page.locator('#bind-plan').getByText('证据已有更新').waitFor();
    await page.getByRole('button',{name:'重发合订第 3 版'}).click();
    await page.locator('#office p.message[role="status"]',{hasText:'不能把尚有问题的版本作为新的有效全册'}).waitFor();
    facts.afterUiBlock=(await getJson(origin+'/api/compilations/'+BOOK)).body.versions.length;
    assert.equal(facts.afterUiBlock,2);
    const gate=await postJson(origin+'/api/compilations/'+BOOK+'/reissue',{actor:'YAN',request:request(),
      expected:2,note:'绕过界面的直接提交',items:[
        {id:'RECYCLE',release:2},{id:'RESPONSE',release:1},{id:'TRIAL',release:1}]});
    assert.equal(gate.status,409);
    assert.equal(gate.body.code,'compilation-gate');
    facts.gateCode=gate.body.code;
    facts.afterApiBlock=(await getJson(origin+'/api/compilations/'+BOOK)).body.versions.length;
    assert.equal(facts.afterApiBlock,2);

    // 读者打开最新合订：第 2 版仍有效，但 RESPONSE 篇目诚实标注待复核
    await page.goto(origin+'/compilations/'+BOOK+suffix);
    await waitCompilation(page);
    phases.guardPublic=await probe.stats();
    if(mode==='split') assert.ok(phases.guardPublic.bytes<=BUDGET,`护栏公开页脚本 ${phases.guardPublic.bytes}`);
    await page.locator('.compilation-sheet[data-version="2"]').waitFor();
    await page.locator('[data-article="RESPONSE"] .status.recheck',{hasText:'材料更新 · 待复核'}).waitFor();

    // —— 恢复路径：RESPONSE 重新核校刊发为 2，随后重发第 3 版成功 ——
    act('RESPONSE','reopen');
    act('RESPONSE','propose');
    act('RESPONSE','review',{verdict:'approve'});
    act('RESPONSE','publish');
    facts.respRelease2=(await getJson(origin+'/api/public/RESPONSE/2')).body;
    assert.equal(facts.respRelease2.packet.numbers.current.perMille,767);
    await page.goto(origin+'/office'+suffix);
    await probe.ready('queue');
    await page.getByRole('button',{name:'合订简报'}).click();
    await probe.ready('bind');
    await page.getByRole('button',{name:'重发合订 '+BOOK}).click();
    await page.getByLabel('合订篇目 2').selectOption('RESPONSE@2');
    await page.getByRole('button',{name:'校验合订篇目'}).click();
    await page.locator('#bind-plan[data-valid="true"]').waitFor();
    await page.getByRole('button',{name:'重发合订第 3 版'}).click();
    await page.getByText('3 个版本（最新第 3 版）').waitFor();
    facts.v3=await getJson(origin+'/api/compilations/'+BOOK);
    assert.deepEqual(pinOf(facts.v3.body),[['RECYCLE',2],['RESPONSE',2],['TRIAL',1]]);
    assert.deepEqual(ratesOf(facts.v3.body),[720,767,800]);

    await page.goto(origin+'/compilations/'+BOOK+suffix);
    await waitCompilation(page);
    phases.compV3=await probe.stats();
    if(mode==='split') assert.ok(phases.compV3.bytes<=BUDGET,`v3 合订脚本传输 ${phases.compV3.bytes}`);
    await page.locator('.compilation-sheet[data-version="3"]').waitFor();
    assert.equal(await page.locator('[data-article="RECYCLE"] .pin-number').textContent(),'2');
    assert.equal(await page.locator('[data-article="RESPONSE"] .pin-number').textContent(),'2');
    assert.equal(await page.locator('[data-article="TRIAL"] .pin-number').textContent(),'1');
    await page.locator('[data-article="RESPONSE"]').getByText('76.7%').first().waitFor();
    assert.equal(phases.compV3.overflow,false,'v3 合订页横向溢出');

    if(probe.errors.length) throw new Error('Chromium 页面错误：'+probe.errors.join(' | '));
    return {phases,facts};
  } finally {
    if(probe) await probe.context.close();
    await new Promise(done=>station.server.close(done));
  }
}

const folder=await mkdtemp(join(tmpdir(),'brand-009-'));
let browser;
try {
  const directory=join(folder,'out');
  await bundle(directory);
  browser=await browserStart();
  const modes=(process.env.J009_MODES??'split,full').split(',').map(s=>s.trim()).filter(Boolean);
  const runs={};
  for(const mode of modes) runs[mode]=await journey(browser,folder,directory,mode);
  if(runs.split&&runs.full) assert.deepEqual(runs.split.facts,runs.full.facts,'拆包与整包办理结果不一致');
  const budgetRun=runs.split??runs[modes[0]];
  if(runs.split) {
    for(const phase of BUDGET_PHASES) {
      assert.ok(budgetRun.phases[phase],`缺少阶段统计 ${phase}`);
      assert.ok(budgetRun.phases[phase].bytes<=BUDGET,`${phase} 累计脚本 ${budgetRun.phases[phase].bytes} 超过 4 KiB`);
    }
  }
  for(const run of Object.values(runs)) {
    for(const [name,row] of Object.entries(run.phases)) {
      assert.ok(row.bytes>0&&!row.overflow,`阶段 ${name} 统计异常 ${JSON.stringify(row)}`);
    }
  }
  const report={
    ok:true, exercise:'brand-evidence-009', chromium:browser.version(), viewport, network,
    modes, budgetBytes:BUDGET,
    scriptBytes:Object.fromEntries(Object.entries(runs).map(([mode,run])=>[mode,
      Object.fromEntries(BUDGET_PHASES.map(name=>[name,run.phases[name]?.bytes??null]))])),
    phases:Object.fromEntries(Object.entries(runs).map(([mode,run])=>[mode,run.phases])),
    facts:budgetRun.facts, equivalent:Boolean(runs.split&&runs.full),
  };
  console.log(JSON.stringify(report,null,2));
} catch(error) {
  console.error('JOURNEY009 FAILED:',error?.stack??error);
  process.exitCode=1;
} finally {
  if(browser) await browser.close();
  await rm(folder,{recursive:true,force:true});
}
