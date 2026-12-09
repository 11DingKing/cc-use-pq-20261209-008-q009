import { r as read, h as feedback, e as el, b as button, p as panel, t as table, i as input, g as text, j as commit, f as field, d as rate, k as preview, c as status } from './dom-fb769e5b.js';

const SLOT_NAMES=['合订篇目 1','合订篇目 2','合订篇目 3'];
const optionValue=(id,release)=>id+'@'+release;
const parseValue=value=>{ const [id,release]=value.split('@'); return {id,release:Number(release)}; };
const STATUS_TEXT={ current:'当前有效',recheck:'待复核',superseded:'已替代' };

function planPanel(plan) {
  const box=el('div',{id:'bind-plan','data-valid':String(plan.valid)});
  if(plan.valid) {
    box.append(el('p',{class:'comp-ok',role:'status'},'校验通过 · 三项均为当前有效刊发，可以签发新合订版。'));
    box.append(table(['声明','刊发号','标题','比率','状态'],plan.items.map(item=>[
      item.id,String(item.release),item.title,rate(item.perMille),status(item.status),
    ])));
    return box;
  }
  const rows=plan.blockers.map(blocker=>[
    el('strong',{},blocker.id), '刊发 '+blocker.release, blocker.message, status(blocker.status),
  ]);
  box.append(el('p',{class:'warning',role:'alert'},'校验未通过 · 不能把尚有问题的版本作为新的有效全册。请先把问题篇目重新审校刊发，再替换为新刊发号。'));
  box.append(table(['声明','钉住刊发号','阻断原因','当前状态'],rows));
  return box;
}

async function render(context) {
  const data=await read('/api/compilations');
  if(!context.active()) return;
  const books=data.books??[];
  const catalog=data.catalog??[];
  const output=feedback();
  let mode={kind:'create'};

  const bookRows=books.map(book=>[
    el('a',{href:'/compilations/'+book.id},book.id),
    el('a',{href:'/compilations/'+book.id},book.title),
    book.period,
    book.versions+' 个版本（最新第 '+book.latestVersion+' 版）',
    el('a',{href:'/compilations/'+book.id+'/'+book.latestVersion},'打开第 '+book.latestVersion+' 版'),
    button('重发合订 '+book.id,()=>loadReissue(book)),
  ]);
  const booksPanel=panel('已签发的合订期',
    books.length?table(['期号','标题','合订月','版本','读者地址','办理'],bookRows)
      :el('p',{},'还没有合订期。三项声明正式刊发后，在下方签发本期合订。'),
    el('p',{class:'muted'},'读者地址形如 /compilations/期号；每一版都有固定地址，旧版事实不随后续更正改变。'));

  const idInput=input('合订期号',{value:'BRIEF-2026-12',maxlength:48});
  const titleInput=input('简报标题',{value:'品牌声明月度合订 · 2026-12',maxlength:84});
  const periodInput=input('合订月份',{type:'month',value:'2026-12'});
  const noteInput=text('合订办理说明','');
  const slotSelects=SLOT_NAMES.map(name=>el('select',{'aria-label':name}));
  const planBox=el('div',{});

  function fillSlots(chosen) {
    slotSelects.forEach((select,index)=>{
      const options=catalog.flatMap(stmt=>stmt.releases.map(rel=>{
        const value=optionValue(stmt.id,rel.release);
        const label=stmt.title+' · '+stmt.id+' 刊发'+rel.release+' · '+rate(rel.perMille)+
          ' · '+(STATUS_TEXT[rel.status]??rel.status);
        return el('option',{value},label);
      }));
      select.replaceChildren(...options);
      if(chosen) {
        select.value=chosen[index]??'';
      } else {
        const stmt=catalog[index];
        const rel=stmt?.releases.find(row=>row.current)??stmt?.releases.at(-1);
        if(stmt&&rel) select.value=optionValue(stmt.id,rel.release);
      }
    });
  }
  fillSlots(null);

  function body() {
    return {
      id:idInput.value.trim(), title:titleInput.value.trim(), period:periodInput.value,
      note:noteInput.value, items:slotSelects.map(select=>parseValue(select.value)),
    };
  }

  const previewButton=button('校验合订篇目',async()=>{
    previewButton.disabled=true;
    try {
      const plan=await preview('/api/compilations/preview',body());
      if(!context.active()) return;
      planBox.replaceChildren(planPanel(plan));
    } catch(error) {
      planBox.replaceChildren(el('p',{class:'warning',role:'alert'},error.message));
    } finally { previewButton.disabled=false; }
  });

  const submit=commit('签发合订第 1 版',output,()=>{
    const payload=body();
    if(mode.kind==='create') return ['/api/compilations',{actor:'YAN',...payload}];
    return ['/api/compilations/'+mode.id+'/reissue',{actor:'YAN',expected:mode.expected,...payload}];
  },async()=>{ if(context.active()) await context.refresh(); });

  function loadReissue(book) {
    mode={kind:'reissue',id:book.id,expected:book.latestVersion};
    idInput.value=book.id;
    idInput.disabled=true;
    titleInput.value=book.title;
    periodInput.value=book.period;
    noteInput.value=book.note??'';
    fillSlots(book.items.map(pin=>optionValue(pin.id,pin.release)));
    submit.textContent='重发合订第 '+(book.latestVersion+1)+' 版';
    planBox.replaceChildren();
    output.textContent='';
    formPanel.scrollIntoView({block:'start'});
  }

  const formPanel=panel('办理本期合订（三项正式刊发声明）',
    el('p',{class:'muted'},'先校验再签发。重发时保留未改篇的原刊发号，只把已更正的篇目替换为重新刊发的新号；若另一篇证据已变动但尚未重新核校刊发，校验与签发都会拒绝，不会把问题版本当作新的有效全册。'),
    field('合订期号（读者地址 /compilations/期号）',idInput),
    field('简报标题',titleInput),
    field('合订月份',periodInput),
    ...slotSelects.map((select,index)=>field('第'+['一','二','三'][index]+'篇 · 选择真正收录的刊发号',select)),
    field('办理说明',noteInput),
    previewButton,planBox,submit,output);

  context.root.replaceChildren(booksPanel,formPanel);
}

export { render };
