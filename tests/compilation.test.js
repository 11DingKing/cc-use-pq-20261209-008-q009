import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Archive,validate } from '../edition/store.js';
import { Office } from '../edition/service.js';
import { makeExample } from '../edition/example.js';

const clock=()=>new Date('2026-12-09T09:00:00Z');

function setup(t) {
  const root=mkdtempSync(join(tmpdir(),'brand-comp-test-'));
  const file=join(root,'brand.sqlite');
  const archive=new Archive(file,makeExample,clock);
  const office=new Office(archive);
  let serial=0;
  const request=()=>'REQ-'+(++serial);
  t.after(()=>{archive.close();rmSync(root,{recursive:true,force:true});});
  const action=(id,verb,extra={})=>{
    const detail=office.statement(id);
    const actor={edit:'YAN',propose:'YAN',review:'ZHOU',publish:'LU',reopen:'YAN'}[verb];
    return office.action(id,verb,{actor,request:request(),expected:detail.statement.version,
      fingerprint:detail.facts.fingerprint,note:'模拟办理',...extra});
  };
  const addSource=(patch={})=>office.record({actor:'LIN',request:request(),
    site:'EAST',metric:'reuse',period:'2026-11',revision:2,numerator:4,denominator:20,
    document:'EAST-REUSE-2026-11',summary:'实际账目更正',...patch});
  const completeTrial=()=>addSource({site:'WEST',metric:'inspected',revision:1,numerator:7,denominator:10,
    document:'WEST-INSPECTED-2026-11',summary:'西城验收补齐'});
  const publish=id=>{
    action(id,'propose');
    action(id,'review',{verdict:'approve'});
    action(id,'publish');
  };
  const threePins=()=>[{id:'RECYCLE',release:1},{id:'RESPONSE',release:1},{id:'TRIAL',release:1}];
  const bindFirst=(id='BRIEF-2026-12')=>office.createCompilation({actor:'YAN',request:request(),id,
    title:'品牌声明月度合订 · 2026-12',period:'2026-12',note:'十二月首期合订',items:threePins()});
  return {office,archive,action,addSource,completeTrial,publish,threePins,bindFirst,request};
}

test('三项声明齐备后可签发合订，各篇钉号与当时来源材料可回查',t=>{
  const {office,completeTrial,publish,bindFirst}=setup(t);
  completeTrial();
  publish('RESPONSE');
  publish('TRIAL');
  assert.equal(office.directory().length,3);
  const created=bindFirst();
  assert.equal(created.compilation.versions.length,1);
  const view=office.compilation('BRIEF-2026-12',1);
  assert.deepEqual(view.current.items.map(i=>[i.id,i.release]),
    [['RECYCLE',1],['RESPONSE',1],['TRIAL',1]]);
  assert.deepEqual(view.current.items.map(i=>i.perMille),[760,783,800]);
  assert.equal(view.current.items[0].references.length,4);
  assert.equal(view.current.items[1].references.length,2);
  assert.equal(view.current.items[2].references.length,3);
  assert.ok(view.current.items[2].references.some(r=>r.site==='WEST'&&r.revision===1&&r.numerator===7));
  assert.equal(office.compilationDownload('BRIEF-2026-12',1).items[2].denominator,20);
  const listed=office.compilations();
  assert.equal(listed.books[0].latestVersion,1);
  assert.deepEqual(listed.catalog.map(s=>s.id),['RECYCLE','RESPONSE','TRIAL']);
});

test('单篇更正重刊后重发合订：未改篇保留原号，更正篇替换新号，两版事实各自冻结',t=>{
  const {office,addSource,action,completeTrial,publish,bindFirst,threePins,request}=setup(t);
  completeTrial(); publish('RESPONSE'); publish('TRIAL');
  bindFirst();
  // 仅 RECYCLE 出现数据更正并重新审校刊发
  addSource();
  action('RECYCLE','reopen');
  action('RECYCLE','propose');
  action('RECYCLE','review',{verdict:'approve'});
  action('RECYCLE','publish');
  assert.equal(office.release('RECYCLE',2).packet.numbers.current.perMille,720);
  assert.equal(office.release('RESPONSE',1).status,'current');
  assert.equal(office.release('TRIAL',1).status,'current');
  // 重发第 2 版
  const result=office.reissueCompilation('BRIEF-2026-12',{actor:'YAN',request:request(),expected:1,
    note:'受影响篇目替换为更正刊发',items:[
      {id:'RECYCLE',release:2},{id:'RESPONSE',release:1},{id:'TRIAL',release:1}]});
  assert.equal(result.compilation.versions.length,2);
  const latest=office.compilation('BRIEF-2026-12');
  assert.equal(latest.version,2);
  assert.ok(latest.isLatest);
  assert.deepEqual(latest.current.items.map(i=>[i.id,i.release]),
    [['RECYCLE',2],['RESPONSE',1],['TRIAL',1]]);
  assert.deepEqual(latest.current.items.map(i=>i.perMille),[720,783,800]);
  assert.deepEqual(latest.current.items.map(i=>i.status),['current','current','current']);
  // 原合订版仍是当时事实
  const first=office.compilation('BRIEF-2026-12',1);
  assert.deepEqual(first.current.items.map(i=>[i.id,i.release]),threePins().map(p=>[p.id,p.release]));
  assert.deepEqual(first.current.items.map(i=>i.perMille),[760,783,800]);
  assert.equal(first.current.items[0].status,'superseded');
  assert.ok(first.current.items[0].references.some(r=>
    r.document==='EAST-REUSE-2026-11'&&r.revision===1&&r.numerator===8));
  assert.ok(latest.current.items[0].references.some(r=>
    r.document==='EAST-REUSE-2026-11'&&r.revision===2&&r.numerator===4));
  // 无关刊发的状态与凭证不受单篇更正影响
  assert.equal(office.release('RESPONSE',1).packet.numbers.current.numerator,47);
  assert.equal(office.release('TRIAL',1).packet.numbers.current.numerator,16);
  assert.equal(office.compare('RECYCLE',1,2).change,-40);
});

test('另一篇在合订过程中出现证据变动时，问题版本不能成为新有效全册；恢复核校后可重发',t=>{
  const {office,addSource,action,completeTrial,publish,bindFirst,request}=setup(t);
  completeTrial(); publish('RESPONSE'); publish('TRIAL');
  bindFirst();
  // 另一篇 RESPONSE 的来源更新到 revision 2，但尚未重新审校刊发
  addSource({site:'EAST',metric:'resolved',document:'EAST-RESOLVED-2026-11',numerator:16});
  assert.equal(office.release('RESPONSE',1).status,'recheck');
  const stalePins=[{id:'RECYCLE',release:1},{id:'RESPONSE',release:1},{id:'TRIAL',release:1}];
  const plan=office.compilationPlan({items:stalePins});
  assert.equal(plan.valid,false);
  assert.ok(plan.blockers.some(b=>b.id==='RESPONSE'&&b.status==='recheck'));
  // 新建另一期也被闸门拒绝，且不留任何合订
  assert.throws(()=>office.createCompilation({actor:'YAN',request:request(),id:'BRIEF-2026-13',
    title:'不应存在的合订',period:'2026-12',items:stalePins}),e=>e.code==='compilation-gate');
  assert.throws(()=>office.compilation('BRIEF-2026-13'),{code:'compilation-missing'});
  // 对已存在期号的重发同样拒绝，版本停在 1
  assert.throws(()=>office.reissueCompilation('BRIEF-2026-12',{actor:'YAN',request:request(),expected:1,items:stalePins}),
    e=>e.code==='compilation-gate');
  assert.equal(office.compilation('BRIEF-2026-12').version,1);
  // 选用已被替代的旧刊发号同样被拦
  addSource(); // RECYCLE 更正到 revision 2
  action('RECYCLE','reopen');action('RECYCLE','propose');action('RECYCLE','review',{verdict:'approve'});action('RECYCLE','publish');
  const supersededPlan=office.compilationPlan({items:stalePins});
  assert.ok(supersededPlan.blockers.some(b=>b.id==='RECYCLE'&&b.status==='superseded'));
  // 岗位与输入约束
  assert.throws(()=>office.createCompilation({actor:'LIN',request:request(),id:'BRIEF-2026-14',
    title:'岗位错误',period:'2026-12',items:stalePins}),{code:'desk-role'});
  assert.throws(()=>office.createCompilation({actor:'YAN',request:request(),id:'BRIEF-2026-14',
    title:'篇目数量错误',period:'2026-12',items:stalePins.slice(0,2)}),{code:'compilation-items'});
  assert.throws(()=>office.createCompilation({actor:'YAN',request:request(),id:'BRIEF-2026-14',
    title:'重复篇目',period:'2026-12',
    items:[{id:'RECYCLE',release:1},{id:'RECYCLE',release:1},{id:'TRIAL',release:1}]}),
    {code:'compilation-duplicate'});
  assert.throws(()=>office.reissueCompilation('BRIEF-2026-12',{actor:'YAN',request:request(),expected:9,
    items:[{id:'RECYCLE',release:2},{id:'RESPONSE',release:1},{id:'TRIAL',release:1}]}),
    {code:'compilation-moved'});
  // RESPONSE 重新核校刊发为 2 后，三篇均 current，重发成功
  action('RESPONSE','reopen');action('RESPONSE','propose');action('RESPONSE','review',{verdict:'approve'});action('RESPONSE','publish');
  assert.equal(office.release('RESPONSE',2).packet.numbers.current.numerator,46);
  const ok=office.reissueCompilation('BRIEF-2026-12',{actor:'YAN',request:request(),expected:1,
    note:'两篇更正均已重新刊发',items:[
      {id:'RECYCLE',release:2},{id:'RESPONSE',release:2},{id:'TRIAL',release:1}]});
  assert.equal(ok.compilation.versions.length,2);
  assert.deepEqual(office.compilation('BRIEF-2026-12').current.items.map(i=>[i.id,i.release]),
    [['RECYCLE',2],['RESPONSE',2],['TRIAL',1]]);
});

test('相同流水重放返回原合订结果；档案校验覆盖合订快照',t=>{
  const {office,archive,completeTrial,publish,bindFirst,request}=setup(t);
  completeTrial();publish('RESPONSE');publish('TRIAL');
  const args={actor:'YAN',request:request(),id:'BRIEF-2026-12',title:'月度合订',period:'2026-12',
    items:[{id:'RECYCLE',release:1},{id:'RESPONSE',release:1},{id:'TRIAL',release:1}]};
  const first=office.createCompilation(args);
  assert.equal(first.replayed,false);
  const second=office.createCompilation({...args});
  assert.equal(second.replayed,true);
  assert.equal(office.compilation('BRIEF-2026-12').versions.length,1);
  const raw=JSON.parse(archive.record().state);
  validate(raw);
  const tampered=structuredClone(raw);
  tampered.compilations['BRIEF-2026-12'].versions[0].snapshot[0].perMille=1;
  assert.throws(()=>validate(tampered),{code:'store-invariant'});
  const badPin=structuredClone(raw);
  badPin.compilations['BRIEF-2026-12'].versions[0].items[0].release=9;
  assert.throws(()=>validate(badPin),{code:'store-invariant'});
});
