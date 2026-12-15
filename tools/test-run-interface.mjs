// /ruby run 手动分析接口回归测试（假酒馆 + 假 AI generateRaw + 斜杠原语 mock）：任务解析/批量/结果结构/错误路径
// 用法: node tools/test-run-interface.mjs
// /ruby run 手动分析接口单元测试（假酒馆 + 假 AI generateRaw）：任务解析/批量/结果结构/错误路径
import { EventEmitter } from 'node:events';

const eventSource = new EventEmitter();
const eventTypes = { CHAT_CHANGED: 'chat_changed', GENERATION_ENDED: 'generation_ended', MESSAGE_RECEIVED: 'message_received', CHAT_COMPLETION_SETTINGS_READY: 'chat_completion_settings_ready' };
const CHAT_BOOK = 'ruby-测试角色·剧情分析';
const CHAR_BOOK = '测试角色';
const BOOKS = { [CHAT_BOOK]: { entries: {} }, [CHAR_BOOK]: { entries: {} } };
let uidSeq = 0;
const addEntry = (book, key, content) => {
    const uid = ++uidSeq;
    BOOKS[book].entries[uid] = { uid, key: Array.isArray(key) ? key : [key], comment: '', content, disable: false, constant: false };
};
addEntry(CHAR_BOOK, '沛霖内心提示', '任务指令…');
addEntry(CHAR_BOOK, '沛霖生理提示', '任务指令…');

const CARD_CONFIG = {
    presets: [{
        id: 'p1', name: '方案一', cycleLength: 2,
        tasks: [
            { id: 1, displayName: '沛霖内心', promptKey: '沛霖内心提示', outputKey: '沛霖内心', extraKeys: '沛霖', keywordScanKeywords: ['沛霖'], enabled: true, useReferences: [], useOutputs: [], position: 1, depth: 4, order: 9 },
            { id: 2, displayName: '沛霖生理', promptKey: '沛霖生理提示', outputKey: '沛霖生理', extraKeys: '沛霖', keywordScanKeywords: ['沛霖'], enabled: true, useReferences: [], useOutputs: [], position: 1, depth: 4, order: 10 },
            { id: 3, displayName: '禁用任务', promptKey: '', outputKey: '禁用输出', enabled: false, useReferences: [], useOutputs: [], position: 1, depth: 4, order: 11 },
        ],
        startupTask: { enabled: false, displayName: '开局', useReferences: [], useOutputs: [] },
        director: { enabled: false },
        referencePool: [],
    }],
    activePresetId: 'p1',
};
const chat = [{ is_user: true, mes: '开场' }, { is_user: false, mes: '正文1' }];
const chatMetadata = {}, extensionSettings = {};

// 假 AI 接缝：generateRaw（主通道）
let fakeAiResult = '对user:\n  关系趋势: 更近了';
let aiCalls = 0;
let lastPrompt, onModel;

const _VARS = {};
const fakeCtx = () => ({
    eventSource, eventTypes,
    chat, chatMetadata,
    name2: '测试角色',
    characterId: 0,
    characters: [{ name: '测试角色', avatar: 'none', data: { extensions: { RubyAnalyzer: CARD_CONFIG } } }],
    chatLength: chat.length,
    mainApi: 'openai',
    getCurrentChatId: () => 'test-chat',
    saveMetadata: async () => { },
    saveMetadataDebounced: async () => { },
    loadWorldInfo: async (name) => JSON.parse(JSON.stringify({ entries: BOOKS[name]?.entries || {} })),
    saveWorldInfo: async (name, data) => { BOOKS[name].entries = JSON.parse(JSON.stringify(data.entries)); },
    generateRaw: async options => { aiCalls++; lastPrompt = JSON.stringify(options.prompt); onModel?.(); return fakeAiResult; },
    executeSlashCommandsWithOptions: async (cmd) => {
        // 模拟 ST 斜杠原语：管道 |、setvar/getvar、setentryfield、createentry、getchatbook/getcharbook
        const VARS = _VARS;
        const parseVal = (s) => {
            s = String(s ?? '').trim();
            if (s.startsWith('"') && s.endsWith('"')) { try { return JSON.parse(s); } catch { return s.slice(1, -1); } }
            return s;
        };
        const run = async (one, piped) => {
            const c = String(one).trim();
            if (c.startsWith('/getchatbook')) return { pipe: CHAT_BOOK };
            if (c.startsWith('/getcharbook')) return { pipe: CHAR_BOOK };
            let m = c.match(/^\/createentry file="([^"]+)" key="([^"]+)" ""$/);
            if (m) {
                const uid = ++uidSeq;
                BOOKS[m[1]].entries[uid] = { uid, key: [m[2]], comment: '', content: '', disable: false, constant: false, position: 0, order: 100, depth: 4 };
                return { pipe: String(uid) };
            }
            m = c.match(/^\/setvar key=(\S+) ([\s\S]*$)/);
            if (m) { VARS[m[1]] = parseVal(m[2]); return { pipe: '' }; }
            m = c.match(/^\/getvar (\S+)$/);
            if (m) return { pipe: String(VARS[m[1]] ?? '') };
            m = c.match(/^\/setentryfield file="([^"]+)" uid=(\d+) field=(\w+)(?: (.*))?$/);
            if (m) {
                const book = BOOKS[m[1]]; const uid = parseInt(m[2], 10); const field = m[3];
                const rawVal = m[4] !== undefined ? parseVal(m[4]) : String(piped ?? '');
                const e = book?.entries[uid];
                if (!e) return { pipe: '', isError: true, errorMessage: `uid ${uid} not found` };
                if (field === 'key' || field === 'keysecondary') {
                    e[field] = String(rawVal).split(',').map((s) => s.trim()).filter(Boolean);
                } else if (['constant', 'disable', 'selective', 'excludeRecursion', 'preventRecursion'].includes(field)) {
                    e[field] = rawVal === '1' || rawVal === 1 || rawVal === 'true';
                } else if (['position', 'order', 'depth', 'selectiveLogic'].includes(field)) {
                    e[field] = parseInt(rawVal, 10) || 0;
                } else {
                    e[field] = rawVal;
                }
                return { pipe: '' };
            }
            return { pipe: '' };
        };
        const parts = String(cmd).split('|').map((s) => s.trim());
        let result = { pipe: '' };
        for (const p of parts) {
            result = await run(p, result?.pipe);
            if (result?.isError) return result;
        }
        return result;
    },
    extensionSettings,
    saveSettings: async () => { },
    substituteParams: (s) => String(s),
});
globalThis.window = { SillyTavern: { getContext: () => fakeCtx() }, toastr: {}, addEventListener: () => { }, dispatchEvent: () => { } };
globalThis.CustomEvent = class { constructor(t, o) { this.type = t; this.detail = o?.detail; } };
globalThis.document = { createElement: () => ({ style: {}, classList: { toggle: () => { } }, addEventListener: () => { }, appendChild: () => { }, remove: () => { }, querySelector: () => null }), addEventListener: () => { }, removeEventListener: () => { }, body: { appendChild: () => { } }, getElementById: () => null };

const engine = await import('../src/engine.js');
const configMod = await import('../src/config.js');

let fails = 0;
const ok = (c, m) => { if (!c) { console.log('FAIL ' + m); fails++; } };

// 0. resolveTask 各解析路径
const { data } = configMod.resolveConfig();
const preset = data.presets[0];
const { resolveTask } = engine;
ok(resolveTask('1', preset)?.id === 1, 'id 解析');
ok(resolveTask('沛霖内心', preset)?.id === 1, 'displayName 解析');
ok(resolveTask('沛霖内心提示', preset)?.id === 1, 'promptKey 解析');
ok(resolveTask('沛霖生理', preset)?.id === 2, 'outputKey 解析');
ok(resolveTask('沛霖', preset)?.id === 1, '捕捉关键词解析');
ok(resolveTask('禁用任务', preset)?.enabled === false, '禁用任务可解析但 enabled=false');
ok(resolveTask('不存在', preset) === null, '未命中 null');

// 1. 单任务手动执行（名字）→ 结果结构 + 世界书写入
const r1 = await engine.forceRun('task', '沛霖内心');
ok(r1.ok === true && r1.completed === 1 && r1.failed === 0, '单任务 ok: ' + JSON.stringify(r1).slice(0, 100));
ok(r1.tasks[0].name === '沛霖内心' && r1.tasks[0].outputKey === '沛霖内心', '结果含 outputKey');
const written = Object.values(BOOKS[CHAT_BOOK].entries).find((e) => (e.key || []).includes('沛霖内心'));
ok(!!written && String(written.content).includes('更近了'), '输出已写入聊天世界书');
ok(aiCalls === 1, 'AI 调用 1 次: ' + aiCalls);

// 2. 批量（outputKey + id 混用逗号分隔）
const r2 = await engine.forceRun('task', '沛霖生理,1');
ok(r2.completed === 2, '批量 2 任务完成: ' + r2.summary);
ok(r2.tasks.length === 2 && r2.tasks.every((t) => t.ok), '批量结果齐');

// 3. 未启用/不存在 → 报错
let err3 = '';
try { await engine.forceRun('task', '禁用任务'); } catch (e) { err3 = e.message; }
ok(err3.includes('未找到启用的任务'), '禁用任务报错: ' + err3.slice(0, 40));
let err4 = '';
try { await engine.forceRun('task', '不存在的任务'); } catch (e) { err4 = e.message; }
ok(err4.includes('未找到'), '不存在报错');

// 4. 混合：一个命中一个未命中 → 命中的照跑
const r5 = await engine.forceRun('task', '沛霖内心, 不存在的任务');
ok(r5.completed === 1 && r5.ok === true, '混合批量只跑命中的: ' + r5.summary);

// 5. 空结果失败路径
fakeAiResult = 'x'; // 长度<2 → 内容过短失败
const r6 = await engine.forceRun('task', '沛霖内心');
ok(r6.ok === false && r6.failed === 1 && r6.tasks[0].reason === '内容过短', '空结果失败: ' + JSON.stringify(r6.tasks[0]));

// 6. Haro 参考、双语、角色隔离、请求期间滑动和缺失插件。
const { selectPerspective, reviewText } = await import('../src/haro.js');
const { strict: assert } = await import('node:assert');
CARD_CONFIG.summaryProvider = 'haro';
chat[1].mes = '<ta_source>one</ta_source><ta_zh>第一段<ta_inner>心声</ta_inner></ta_zh><ta_zh>第二段</ta_zh><ta_graph_delta>建图</ta_graph_delta><ta_record>秘密</ta_record>';
let access = 'public';
globalThis.__haroMemory__ = {
    status: () => ({ enabled: true, activeNpc: '甲', analysisAccess: access, chatId: 'test-chat' }),
    getAnalysisSnapshot: req => ({ ...req, version: 1, text: req.perspective === 'npc' ? '甲的转述' : '共同证据', blockedIndices: [] }),
};
fakeAiResult = '公开结果';
chatMetadata.world_info = '当前聊天';
const output = { key: ['沛霖内心'], world: '当前聊天', content: '她很紧张' };
assert.deepEqual(engine.writingOutputs([output, { ...output, disable: true },
    { ...output, world: '角色书' }, { ...output, key: ['设定'] }]),
    [{ key: '沛霖内心', text: '她很紧张' }]);
const beforeReview = JSON.stringify(chatMetadata);
const beforeReviewBooks = JSON.stringify(BOOKS);
await engine.reviewHaroNow();
assert.match(reviewText(), /公开结果/);
assert.match(reviewText(), /读至 #1/);
chat[1].swipe_id = 1;
assert.equal(reviewText(), '', 'identical text on another branch cannot reuse the old review');
chat[1].swipe_id = 0;
assert.equal(reviewText(), '', 'switching back cannot resurrect the invalidated result');
await engine.reviewHaroNow();
assert.equal(JSON.stringify(chatMetadata), beforeReview);
assert.equal(JSON.stringify(BOOKS), beforeReviewBooks);
fakeAiResult = JSON.stringify({ character: '可以犹豫', threads: '车票', extra: '不可泄漏' });
configMod.saveUi({ pureManualRun: true });
const beforeAuto = aiCalls;
await assert.rejects(engine.analyzeForWriting({ protocol: 2 }), /更新哈啰/);
await assert.rejects(engine.analyzeForWriting({ automatic: true }), /仅允许手动/);
assert.equal(aiCalls, beforeAuto);
const writing = await engine.analyzeForWriting();
assert.match(lastPrompt, /三红写作分析员/);
assert.doesNotMatch(lastPrompt, /心声|建图|秘密|ta_source|公开结果/);
configMod.saveUi({ pureManualRun: false });
const originalSnapshot = globalThis.__haroMemory__.getAnalysisSnapshot;
let sameScene = true;
let publicText = '共同目击的车票';
globalThis.__haroMemory__.getAnalysisSnapshot = req => ({
    ...originalSnapshot(req),
    writer: { version: 2, rows: [{ id: 'E1', floor: 1, kind: 'fact', text: publicText }], isSameScene: () => sameScene },
});
fakeAiResult = JSON.stringify({ character: { text: '他可以看看车票放在哪个口袋。', evidence: ['E1'], confidence: .8 } });
const guarded = await engine.analyzeForWriting({ protocol: 2 });
assert.match(lastPrompt, /共同目击的车票/);
assert.doesNotMatch(JSON.parse(lastPrompt).at(-1).content, /共同证据|开场|第一段|秘密|心声|公开结果/);
assert.ok(guarded.isCurrent());
chat.push({ is_user: true, mes: '下一句' });
assert.ok(guarded.isCurrent(), 'the next player input is permitted');
chat.push({ is_user: false, mes: '新回复尚未建图' });
assert.ok(!guarded.isCurrent(), 'the next AI reply retires old evidence even before graph indexing');
const beforeDelayed = aiCalls;
await assert.rejects(engine.analyzeForWriting({ protocol: 2 }), { code: 'HARO_NO_CURRENT_ACTION' });
assert.equal(aiCalls, beforeDelayed, 'no model call without an action on the newest reply');
chat.splice(2);
sameScene = false;
assert.ok(!guarded.isCurrent());
sameScene = true;
publicText = '更正车票事实';
assert.ok(!guarded.isCurrent());
globalThis.__haroMemory__.getAnalysisSnapshot = originalSnapshot;
assert.deepEqual(writing.notes, { character: '可以犹豫', threads: '车票' });
assert.equal(writing.chatId, 'test-chat');
assert.equal(writing.through, 1);
assert.ok(writing.isCurrent());
chat.push({ is_user: true, mes: '新行动' });
assert.ok(writing.isCurrent());
chat.pop();
assert.equal(JSON.stringify(chatMetadata), beforeReview);
assert.equal(JSON.stringify(BOOKS), beforeReviewBooks);
assert.match(reviewText(), /公开结果/);
assert.doesNotMatch(reviewText(), /车票/);
fakeAiResult = '公开结果';
assert.equal(configMod.resolveConfig().data.summaryProvider, 'haro');
assert.ok((await engine.forceRun('task', '1')).ok);
for (const s of ['共同证据','第一段','第二段','开场']) assert.ok(lastPrompt.includes(s), s);
assert.doesNotMatch(lastPrompt, /心声|建图|秘密|ta_source/);
selectPerspective('npc');
const before = aiCalls;
assert.equal((await engine.forceRun('task', '1')).ok, false);
assert.equal(aiCalls, before);
access = 'npc';
assert.ok(!writing.isCurrent());
await assert.rejects(engine.analyzeForWriting(), /公开/);
assert.equal(aiCalls, before);
fakeAiResult = '私密意见';
const booksBefore = JSON.stringify(BOOKS);
assert.ok((await engine.forceRun('task', '1')).ok);
assert.match(lastPrompt, /甲的转述/);
assert.doesNotMatch(lastPrompt, /第一段|第二段|开场|心声|秘密|公开结果/);
assert.match(reviewText(), /私密意见/);
assert.equal(JSON.stringify(BOOKS), booksBefore);
assert.ok(!JSON.stringify(chatMetadata).includes('私密意见'));
selectPerspective('public');
assert.equal(reviewText(), '');
onModel = () => { chat[1].mes = '已经换页'; };
assert.equal((await engine.forceRun('task','1')).ok, false);
assert.equal(JSON.stringify(BOOKS), booksBefore);
assert.ok(!writing.isCurrent());
delete globalThis.__haroMemory__;
const beforeMissing = aiCalls;
assert.equal((await engine.forceRun('task','1')).ok, false);
assert.equal(aiCalls, beforeMissing);

console.log(fails === 0 ? '\n=== /ruby run 手动分析接口全部测试通过 ===' : `\n=== ${fails} 项失败 ===`);
process.exit(fails ? 1 : 0);
