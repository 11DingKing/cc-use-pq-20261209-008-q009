import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start } from '../serve.js';
import { bundle } from '../pack/bundle.js';

const clock=()=>new Date('2026-12-09T08:00:00Z');

async function setup(t,{bind=true,stale=false}={}) {
  const root=await mkdtemp(join(tmpdir(),'brand-comp-http-'));
  const directory=join(root,'out');
  const manifest=await bundle(directory);
  const station=await start({port:0,directory,file:join(root,'db.sqlite'),clock});
  t.after(async()=>{await new Promise(done=>station.server.close(done));await rm(root,{recursive:true,force:true});});
  const {office}=station;
  let serial=0;
  const request=()=>'REQ-H'+(++serial);
  const action=(id,verb,extra={})=>{
    const detail=office.statement(id);
    const actor={propose:'YAN',review:'ZHOU',publish:'LU',reopen:'YAN'}[verb];
    return office.action(id,verb,{actor,request:request(),expected:detail.statement.version,
      fingerprint:detail.facts.fingerprint,note:'办理',...extra});
  };
  office.record({actor:'LIN',request:request(),site:'WEST',metric:'inspected',period:'2026-11',
    revision:1,numerator:7,denominator:10,document:'WEST-INSPECTED-2026-11',summary:'补齐'});
  for(const id of ['RESPONSE','TRIAL']) { action(id,'propose'); action(id,'review',{verdict:'approve'}); action(id,'publish'); }
  const pins=[{id:'RECYCLE',release:1},{id:'RESPONSE',release:1},{id:'TRIAL',release:1}];
  if(bind) office.createCompilation({actor:'YAN',request:request(),id:'BRIEF-2026-12',
    title:'品牌声明月度合订 · 2026-12',period:'2026-12',note:'首期',items:pins});
  if(stale) office.record({actor:'LIN',request:request(),site:'EAST',metric:'resolved',period:'2026-11',
    revision:2,numerator:16,denominator:40,document:'EAST-RESOLVED-2026-11',summary:'工单更正'});
  const get=path=>fetch(station.origin+path);
  const post=(path,body)=>fetch(station.origin+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  return {get,post,manifest,directory,origin:station.origin,office,request};
}

test('合订公开页服务端直接可读：两版钉号、比率与来源材料齐全，别名与下载可用',async t=>{
  const {get,manifest}=await setup(t);
  // 首页出现合订入口与读者地址
  const home=await (await get('/')).text();
  assert.match(home,/月度合订简报/);
  assert.match(home,/\/compilations\/BRIEF-2026-12/);
  assert.match(home,/合订简报/);
  // 合订索引页
  const index=await (await get('/compilations')).text();
  assert.match(index,/品牌声明月度合订 · 2026-12/);
  assert.match(index,/第 1 版合订/);
  // 固定版页面：三篇真正收录的刊发号与材料表
  const page=await (await get('/compilations/BRIEF-2026-12/1')).text();
  assert.match(page,/当前有效合订 · 第 1 版/);
  assert.match(page,/真正收录刊发号 <strong class="pin-number">1<\/strong>（声明 RECYCLE）/);
  assert.match(page,/76\.0%/);
  assert.match(page,/78\.3%/);
  assert.match(page,/80\.0%/);
  assert.match(page,/EAST-REUSE-2026-11/);
  assert.match(page,/EAST-RESOLVED-2026-11/);
  assert.match(page,/WEST-INSPECTED-2026-11/);
  assert.match(page,/\/public\/RECYCLE\/1/);
  assert.match(page,/\/public\/RESPONSE\/1/);
  assert.match(page,/\/public\/TRIAL\/1/);
  assert.match(page,/\/api\/compilations\/BRIEF-2026-12\?version=1&amp;download=1/);
  // 别名路径
  const alias=await get('/briefings/BRIEF-2026-12');
  assert.equal(alias.status,200);
  assert.match(await alias.text(),/合订期号 BRIEF-2026-12/);
  // API 视图与下载
  const view=await (await get('/api/compilations/BRIEF-2026-12?version=1')).json();
  assert.equal(view.version,1);
  assert.deepEqual(view.current.items.map(i=>[i.id,i.release]),
    [['RECYCLE',1],['RESPONSE',1],['TRIAL',1]]);
  const download=await get('/api/compilations/BRIEF-2026-12/1?download=1');
  assert.match(download.headers.get('content-disposition'),/BRIEF-2026-12-v1\.json/);
  const packet=await download.json();
  assert.equal(packet.kind,'brand-monthly-compilation');
  assert.equal(packet.items.length,3);
  // 未知合订与未知版本
  assert.equal((await get('/api/compilations/NOPE')).status,404);
  assert.equal((await (await get('/api/compilations/NOPE')).json()).code,'compilation-missing');
  assert.equal((await get('/api/compilations/BRIEF-2026-12/9')).status,404);
  // 默认拆包入口仍然极小，且合订办理逻辑在独立动态块中
  const startChunk=manifest.chunks.find(row=>row.name===manifest.start);
  assert.ok(startChunk.bytes<=4096,`start entry ${startChunk.bytes} bytes exceeds 4 KiB`);
  assert.ok(manifest.chunks.some(row=>row.name.includes('binding-')), 'binding chunk missing');
});

test('HTTP 合订校验与重发闸门：问题版本返回 409，状态不变；合法重发成功',async t=>{
  const {get,post,office,request}=await setup(t,{stale:true});
  const pins=[{id:'RECYCLE',release:1},{id:'RESPONSE',release:1},{id:'TRIAL',release:1}];
  const plan=await post('/api/compilations/preview',{items:pins});
  assert.equal(plan.status,200);
  const planBody=await plan.json();
  assert.equal(planBody.valid,false);
  assert.ok(planBody.blockers.some(b=>b.id==='RESPONSE'&&b.status==='recheck'));
  const blocked=await post('/api/compilations/BRIEF-2026-12/reissue',
    {actor:'YAN',request:request(),expected:1,note:'尝试重发',items:pins});
  assert.equal(blocked.status,409);
  const body=await blocked.json();
  assert.equal(body.code,'compilation-gate');
  assert.match(body.message,/不能把尚有问题的版本作为新的有效全册/);
  const view=await (await get('/api/compilations/BRIEF-2026-12')).json();
  assert.equal(view.versions.length,1);
  // 岗位无权办理合订
  const denied=await post('/api/compilations',{actor:'LIN',request:request(),id:'BRIEF-X',
    title:'越权',period:'2026-12',items:pins});
  assert.equal(denied.status,403);
  assert.equal((await denied.json()).code,'desk-role');
  // RESPONSE 重新核校刊发后，合法重发第 2 版（RESPONSE 换新号，其余保留）
  const action=(id,verb,extra={})=>{
    const detail=office.statement(id);
    const actor={propose:'YAN',review:'ZHOU',publish:'LU',reopen:'YAN'}[verb];
    return office.action(id,verb,{actor,request:request(),expected:detail.statement.version,
      fingerprint:detail.facts.fingerprint,note:'复核',...extra});
  };
  action('RESPONSE','reopen');action('RESPONSE','propose');action('RESPONSE','review',{verdict:'approve'});action('RESPONSE','publish');
  const ok=await post('/api/compilations/BRIEF-2026-12/reissue',{actor:'YAN',request:request(),expected:1,
    note:'RESPONSE 更正后重发',items:[{id:'RECYCLE',release:1},{id:'RESPONSE',release:2},{id:'TRIAL',release:1}]});
  assert.equal(ok.status,200);
  const okBody=await ok.json();
  assert.equal(okBody.compilation.versions.length,2);
  const page2=await (await get('/compilations/BRIEF-2026-12')).text();
  assert.match(page2,/当前有效合订 · 第 2 版/);
  assert.match(page2,/data-article="RESPONSE"[\s\S]*?pin-number">2<\/strong>/);
});
