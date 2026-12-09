import { content, integer, key, month, sites, verify } from '../evidence/contract.js';
import { published } from './publication.js';
import { reconstruct } from '../evidence/reconstruct.js';

// 每月合订固定收录三项已经正式刊发的声明。
export const COMPILATION_SIZE = 3;
export const COMPILATION_STATUS = {
  current: '当前有效刊发',
  recheck: '材料更新 · 待复核',
  superseded: '已由新版替代',
};

export function compilationOf(data, id) {
  key(id, '合订期号');
  const book = data.compilations?.[id];
  verify(book, 'compilation-missing', '没有该合订期', 404);
  return book;
}

function optionalNote(input) {
  if (input?.note === undefined || input?.note === null) return '';
  verify(typeof input.note === 'string', 'text', '办理说明须为文本');
  const note = input.note.trim();
  verify(note.length <= 300, 'text', '办理说明不能超过 300 字');
  return note;
}

// 校验并规范化一篇合订篇目钉住的刊发号；同一期内声明不得重复。
export function pinItems(input) {
  const raw = input?.items;
  verify(Array.isArray(raw) && raw.length === COMPILATION_SIZE, 'compilation-items',
    '本期合订须恰好收录三项正式刊发声明', 422, { expected: COMPILATION_SIZE, actual: Array.isArray(raw) ? raw.length : 0 });
  const seen = new Set();
  return raw.map((row, index) => {
    verify(row && typeof row === 'object', 'compilation-item', '合订篇目格式不正确', 422);
    const id = key(row.id, '声明号');
    const release = integer(row.release, '刊发号', 1);
    verify(!seen.has(id), 'compilation-duplicate', '同一篇声明不能在同一期合订中重复收录', 422);
    seen.add(id);
    return { id, release, order: index };
  });
}

// 把钉住的刊发号解析为冻结刊发包、当前状态与当时来源材料。
export function resolveItems(data, pins) {
  return pins.map(pin => {
    const found = published(data, pin.id, pin.release);
    const { packet, status, latest } = found;
    const check = reconstruct(data, packet);
    return {
      id: packet.id,
      release: packet.release,
      latest,
      status,
      identical: check.identical,
      title: packet.title,
      copy: packet.copy,
      actor: packet.editor,
      at: packet.at,
      period: packet.numbers.current.period,
      metricTitle: packet.numbers.metric.title,
      unit: packet.numbers.metric.unit,
      scope: packet.numbers.selection.scope,
      perMille: packet.numbers.current.perMille,
      numerator: packet.numbers.current.numerator,
      denominator: packet.numbers.current.denominator,
      empty: packet.numbers.current.empty ?? [],
      former: packet.numbers.former ? {
        period: packet.numbers.former.period,
        perMille: packet.numbers.former.perMille,
      } : null,
      exactChange: packet.numbers.exactChange,
      references: check.rows.map(row => ({ ...row, siteTitle: sites[row.site] ?? row.site })),
    };
  });
}

// 合订前校验：每个钉住的刊发都必须是当前有效、且与原证重算一致的版本。
// 旧刊发号可以继续保留在已经签发的历史合订里，但不能把待复核/被替代的版本
// 当作新的有效全册签发。
export function evaluateVolume(data, input) {
  const pins = pinItems(input);
  const items = resolveItems(data, pins);
  const blockers = items
    .filter(item => item.status !== 'current' || !item.identical)
    .map(item => ({
      id: item.id, release: item.release, title: item.title,
      status: item.status, identical: item.identical,
      message: item.status === 'recheck'
        ? `《${item.title}》刊发 ${item.release} 的证据已有更新，须重新审校并刊发后再合订`
        : item.status === 'superseded'
          ? `《${item.title}》刊发 ${item.release} 已被刊发 ${item.latest} 替代，请替换为有依据的新刊发`
          : `《${item.title}》刊发 ${item.release} 与原证重算不一致`,
    }));
  return { pins, items, valid: blockers.length === 0, blockers };
}

function assertIssuable(data, input) {
  const plan = evaluateVolume(data, input);
  verify(plan.valid, 'compilation-gate',
    '合订中仍有需要重新核校或已被替代的篇目，不能把尚有问题的版本作为新的有效全册重发',
    409, { blockers: plan.blockers });
  return plan.items;
}

function versionRecord(version, at, actor, note, items) {
  return {
    version, at, actor, note,
    items: items.map(item => ({ id: item.id, release: item.release })),
    snapshot: items.map(item => ({
      id: item.id, release: item.release, title: item.title,
      perMille: item.perMille,
    })),
  };
}

export function createCompilation(data, input, actor, at) {
  const id = key(input.id, '合订期号');
  verify(!data.compilations?.[id], 'compilation-exists', '该合订期已经建立，请使用重发', 409);
  const title = content(input.title, '简报标题', 84);
  const period = month(input.period);
  const note = optionalNote(input);
  const items = assertIssuable(data, input);
  const book = {
    id, title, period, createdAt: at, createdBy: actor,
    versions: [versionRecord(1, at, actor, note, items)],
  };
  data.compilations[id] = book;
  return book;
}

export function reissueCompilation(data, id, input, actor, at) {
  const book = compilationOf(data, id);
  const expected = integer(input.expected, '合订所见版本', 1);
  const latest = book.versions.at(-1).version;
  verify(expected === latest, 'compilation-moved', '合订期已经重发，请刷新后再办理', 409, { version: latest });
  const note = optionalNote(input);
  const items = assertIssuable(data, input);
  book.versions.push(versionRecord(latest + 1, at, actor, note, items));
  return book;
}

export function listCompilations(data) {
  return Object.values(data.compilations ?? {}).map(book => {
    const latest = book.versions.at(-1);
    return {
      id: book.id, title: book.title, period: book.period,
      createdAt: book.createdAt, createdBy: book.createdBy,
      versions: book.versions.length, latestVersion: latest.version,
      at: latest.at, actor: latest.actor, note: latest.note,
      items: latest.items.map(pin => ({ ...pin })),
    };
  }).sort((a, b) => b.period.localeCompare(a.period) || a.id.localeCompare(b.id));
}

// 编辑台选择刊发号用的全量已刊发目录（含每个声明的全部刊发版与实时状态）。
export function publishedCatalog(data) {
  return Object.values(data.statements)
    .filter(statement => statement.published.length > 0)
    .map(statement => ({
      id: statement.id, title: statement.title,
      releases: statement.published.map(packet => {
        const status = published(data, statement.id, packet.release).status;
        return {
          release: packet.release, at: packet.at,
          perMille: packet.numbers.current.perMille, status,
          current: statement.published.at(-1).release === packet.release,
        };
      }),
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

function versionSummary(book, record, data) {
  return {
    version: record.version, at: record.at, actor: record.actor, note: record.note,
    items: resolveItems(data, record.items),
  };
}

export function compilationView(data, id, version = null) {
  const book = compilationOf(data, id);
  const latest = book.versions.at(-1).version;
  const wanted = version === null || version === undefined ? latest : integer(version, '合订版本', 1);
  const record = book.versions.find(row => row.version === wanted);
  verify(record, 'compilation-version', '该合订版本不存在', 404);
  const versions = book.versions.map(row => ({
    version: row.version, at: row.at, actor: row.actor, note: row.note,
    pins: row.items,
  }));
  return {
    book: { id: book.id, title: book.title, period: book.period, createdAt: book.createdAt, createdBy: book.createdBy },
    version: wanted, latest, isLatest: wanted === latest,
    versions,
    current: versionSummary(book, record, data),
  };
}

// 供读者下载的某一固定合订版 JSON：篇目钉号与当时刊发包一并冻结。
export function compilationPacket(data, id, version = null) {
  const view = compilationView(data, id, version);
  return {
    kind: 'brand-monthly-compilation',
    id: view.book.id, title: view.book.title, period: view.book.period,
    version: view.version, latest: view.latest, issuedAt: view.current.at, actor: view.current.actor,
    note: view.current.note,
    items: view.current.items.map(item => ({
      id: item.id, release: item.release, title: item.title,
      statusAtRead: item.status, perMille: item.perMille,
      numerator: item.numerator, denominator: item.denominator, unit: item.unit,
      references: item.references,
    })),
  };
}
