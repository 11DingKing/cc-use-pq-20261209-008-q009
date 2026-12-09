const tokens={'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'};
export const clean=value=>String(value??'').replace(/[&<>"']/g,ch=>tokens[ch]);
export const rate=number=>number===null?'—':(number/10).toFixed(1)+'%';
const status={ current:'当前公开',recheck:'材料更新 · 待复核',superseded:'已由新版替代' };

export function shell(manifest,page,mode,title,body) {
  const entry=mode==='full'?manifest.full:manifest.start;
  const extra=mode==='full'?'?mode=full':'';
  return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'+
    '<title>'+clean(title)+'</title><link rel="stylesheet" href="/assets/'+clean(manifest.css)+'"></head><body data-page="'+clean(page)+
    '"><header><div><p>公众沟通 · 合成示例</p><h1>品牌声明证据台</h1></div><nav><a href="/'+extra+'">公开目录</a>'+
    '<a href="/compilations'+extra+'">合订简报</a>'+
    '<a href="/office'+extra+'">编辑工作台</a></nav></header><main id="work">'+body+'</main>'+
    '<footer>所有网点、台账和声明均为合成资料</footer><script type="module" src="/assets/'+clean(entry)+'"></script></body></html>';
}

export function directoryRows(rows,mode='') {
  if(!rows.length) return '<p class="muted">未找到符合条件的已发布声明。</p>';
  const query=mode==='full'?'?mode=full':'';
  return '<ol class="release-list">'+rows.map(row=>'<li><article><p class="status '+clean(row.status)+'">'+status[row.status]+
    '</p><h3><a href="/public/'+clean(row.id)+'/'+row.release+query+'">'+clean(row.title)+'</a></h3><p>'+clean(row.period)+
    ' · 刊发 '+row.release+' · '+rate(row.perMille)+'</p></article></li>').join('')+'</ol>';
}

export function home(rows,catalog,search,mode,books=[]) {
  const options=Object.entries(catalog.metrics).map(([code,metric])=>
    '<option value="'+clean(code)+'"'+(search.metric===code?' selected':'')+'>'+clean(metric.title)+'</option>').join('');
  return '<section class="lead"><h2>公开声明</h2><p>按指标或报告月份查看已经刊发的声明与版本。</p>'+
    '<form id="directory" method="get"><label for="metric">指标<select id="metric" name="metric"><option value="">全部指标</option>'+
    options+'</select></label><label for="period">报告月份<input id="period" name="period" type="month" value="'+clean(search.period)+
    '"></label>'+(mode==='full'?'<input type="hidden" name="mode" value="full">':'')+
    '<button type="submit">查找</button></form></section><div id="result" aria-live="polite">'+directoryRows(rows,mode)+'</div>'+
    compilationSection(books,mode);
}

const cnOrdinal=['一','二','三','四','五','六'];
const compStatus={ current:'当前有效刊发',recheck:'材料更新 · 待复核',superseded:'已由新版替代' };
function modeQuery(mode) { return mode==='full'?'?mode=full':''; }

export function compilationSection(books,mode='') {
  const query=modeQuery(mode);
  if(!books.length) return '<section class="comp-index"><h2>月度合订简报</h2><p class="muted">本月合订尚未签发；三项声明正式刊发后可在编辑工作台办理合订。</p></section>';
  return '<section class="comp-index"><h2>月度合订简报</h2><p>每月把三项正式刊发声明合订成对外简报，每版固定收录当时的刊发号与来源材料。</p>'+
    '<ol class="release-list">'+books.map(book=>{
      const pins=book.items.map(pin=>'<li class="comp-pin-line"><a href="/public/'+clean(pin.id)+'/'+pin.release+query+'">'+
        clean(pin.id)+' 刊发 '+pin.release+'</a></li>').join('');
      return '<li><article><p class="status current">第 '+book.latestVersion+' 版合订 · 共 '+book.versions+' 个签发版本</p>'+
        '<h3><a href="/compilations/'+clean(book.id)+query+'">'+clean(book.title)+'</a></h3>'+
        '<p>'+clean(book.period)+' · 合订期号 '+clean(book.id)+' · 最近签发 '+clean(book.at)+'</p>'+
        '<ul class="comp-pins">'+pins+'</ul>'+
        '<p><a href="/compilations/'+clean(book.id)+'">打开合订版地址</a> · '+
        '<a href="/compilations/'+clean(book.id)+'/'+book.latestVersion+query+'">固定第 '+book.latestVersion+' 版</a></p></article></li>';
    }).join('')+'</ol></section>';
}

export function compilationIndexPage(books,mode='') {
  return '<section class="lead"><h2>合订简报</h2><p>品牌部门每月合订三项已正式刊发的声明。读者可查看每一篇真正收录的刊发号与该期来源材料；重发保留未改篇原号，只替换有依据的新刊发。</p>'+
    '<p><a href="/office'+modeQuery(mode)+'">前往编辑工作台办理合订</a></p></section>'+compilationSection(books,mode);
}

function sourceTable(item) {
  const rows=item.references.map(row=>'<tr><td>'+clean(row.siteTitle)+'</td><td>'+clean(row.period)+'</td><td>'+
    clean(row.document)+'</td><td>'+row.revision+'</td><td>'+row.numerator+'</td><td>'+row.denominator+'</td><td>'+
    clean(row.recorded)+'</td></tr>').join('');
  return '<div class="scroll"><table><thead><tr><th scope="col">网点</th><th scope="col">月份</th><th scope="col">来源文件</th>'+
    '<th scope="col">版本</th><th scope="col">分子</th><th scope="col">分母</th><th scope="col">入档时间</th></tr></thead><tbody>'+rows+'</tbody></table></div>';
}

export function compilationPage(view,mode='') {
  const {book,version,latest,isLatest,current}=view;
  const query=modeQuery(mode);
  const versionNav='<nav class="comp-versions" aria-label="合订版本"><span>合订版本：</span>'+
    view.versions.map(v=>'<a class="'+(v.version===version?'active':'')+'" aria-current="'+(v.version===version?'page':'false')+
      '" href="/compilations/'+clean(book.id)+'/'+v.version+query+'">第 '+v.version+' 版</a>').join('')+
    (isLatest?'':'<a href="/compilations/'+clean(book.id)+query+'">打开最新第 '+latest+' 版</a>')+'</nav>';
  const banner=isLatest
    ? '<p class="status current">当前有效合订 · 第 '+version+' 版</p>'
    : '<p class="status superseded">历史合订 · 第 '+version+' 版（最新为第 '+latest+' 版）</p>'+
      '<p class="warning">本版按签发当时的刊发号固定收录，各篇事实与来源保持原版本；更正篇目在新版合订中替换为新刊发。</p>';
  const articles='<ol class="compilation-articles">'+current.items.map((item,index)=>{
    const drift=item.status!=='current'
      ? '<p class="warning" data-drift="'+clean(item.id)+'">该篇当前状态为「'+clean(compStatus[item.status]??item.status)+
        '」；本合订版仍固定保留刊发 '+item.release+' 的事实。<a href="/public/'+clean(item.id)+'/'+item.latest+query+'">查看该篇最新刊发 '+item.latest+'</a></p>'
      : '<p class="comp-ok">收录刊发与当前有效版本一致。</p>';
    return '<li class="comp-article" data-article="'+clean(item.id)+'" data-release="'+item.release+'">'+
      '<div class="comp-article-head"><span class="comp-index">第'+(cnOrdinal[index]??(index+1))+'篇</span>'+
      '<h3><a href="/public/'+clean(item.id)+'/'+item.release+query+'">'+clean(item.title)+'</a></h3>'+
      '<span class="status '+clean(item.status)+'">'+clean(compStatus[item.status]??item.status)+'</span></div>'+
      '<p class="comp-pin">真正收录刊发号 <strong class="pin-number">'+item.release+'</strong>（声明 '+clean(item.id)+
      '）· '+clean(item.period)+' · <span class="measure-inline"><strong>'+rate(item.perMille)+'</strong></span> '+
      item.numerator+' / '+item.denominator+' '+clean(item.unit)+'</p>'+
      (item.former?'<p class="muted">同口径上期 '+clean(item.former.period)+' · '+rate(item.former.perMille)+
        ' · 百分点差 '+(item.exactChange/10).toFixed(1)+'</p>':'')+
      drift+
      '<h4>该期材料 · 按刊发 '+item.release+' 找回的来源</h4>'+sourceTable(item)+
      '<p class="comp-links"><a href="/public/'+clean(item.id)+'/'+item.release+query+'">打开该刊发版页面</a> · '+
      '<a href="/api/public/'+clean(item.id)+'/'+item.release+'?download=1">下载该篇公开凭证</a> · '+
      '<a href="/api/verify/'+clean(item.id)+'/'+item.release+'?download=1">下载复核来源表</a></p>'+
    '</li>';
  }).join('')+'</ol>';
  return '<article class="sheet compilation-sheet" data-compilation="'+clean(book.id)+'" data-version="'+version+'">'+banner+
    '<h2>'+clean(book.title)+'</h2>'+
    '<p class="comp-meta">合订期号 '+clean(book.id)+' · 合订月 '+clean(book.period)+' · 第 '+version+' 版 · 签发时间 '+
    clean(current.at)+' · 办理岗位 '+clean(current.actor)+(current.note?' · 说明：'+clean(current.note):'')+'</p>'+
    versionNav+articles+
    '<p><a href="/api/compilations/'+clean(book.id)+'?version='+version+'&amp;download=1">下载本版合订 JSON（含各篇钉号与来源）</a></p>'+
    '</article>';
}

export function publicView(result,mode) {
  const {packet,status:mark,latest}=result;
  const numbers=packet.numbers,current=numbers.current;
  const url='/public/'+packet.id+'/'+latest+(mode==='full'?'?mode=full':'');
  const prior=numbers.former ? '<p>上期 '+clean(numbers.former.period)+' · '+rate(numbers.former.perMille)+
    ' · 差 '+(numbers.exactChange/10).toFixed(1)+' 个百分点</p>':'';
  return '<article class="sheet"><p class="status '+clean(mark)+'">'+status[mark]+'</p><h2>'+clean(packet.title)+'</h2><p>'+
    clean(packet.copy)+'</p><div class="measure"><strong>'+rate(current.perMille)+'</strong><span>'+current.numerator+
    ' / '+current.denominator+' '+clean(numbers.metric.unit)+'</span></div>'+prior+'<dl><dt>报告月份</dt><dd>'+
    clean(current.period)+'</dd><dt>纳入网点</dt><dd>'+numbers.selection.scope.map(clean).join('、')+
    '</dd><dt>刊发号</dt><dd>'+packet.release+'</dd><dt>刊发记录</dt><dd>'+clean(packet.at)+'</dd></dl>'+
    (current.empty.length?'<p>已明确零样本网点 · '+current.empty.map(clean).join('、')+'</p>':'')+
    (latest!==packet.release?'<p><a href="'+clean(url)+'">打开新版</a></p>':'')+
    '<p><a href="/api/public/'+packet.id+'/'+packet.release+'?download=1">下载公开凭证</a></p>'+
    '<button type="button" id="references" data-id="'+packet.id+'" data-version="'+packet.release+'">查来源文件</button>'+
    (latest>1?'<button type="button" id="versions" data-id="'+packet.id+'" data-latest="'+latest+'">对照最近两版</button>':'')+
    '<button type="button" id="reconstruct" data-id="'+packet.id+'" data-version="'+packet.release+'">复核原值</button><section id="support" aria-live="polite"></section></article>';
}

export function officeHome() {
  return '<section class="lead"><h2>编辑工作台</h2><p>核对收录事实、送审和正式刊发记录。</p>'+
    '<div class="tabbar"><button type="button" data-window="queue">待办声明</button><button type="button" data-window="source">来源台账</button>'+
    '<button type="button" data-window="compose">新建草稿</button><button type="button" data-window="collection">采集进度</button><button type="button" data-window="register">刊发清单</button>'+
    '<button type="button" data-window="bind">合订简报</button></div></section>'+
    '<section id="office" aria-live="polite"><p>读取编辑台</p></section>';
}
