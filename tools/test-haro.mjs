import { parseWritingNotes } from '../src/writing.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { storyBody } from '../src/haro.js';

test('TRANS-AM bilingual prose preserves every translated segment without hidden metadata', () => {
    const raw = '<ta_source>1</ta_source><ta_zh>第一段<ta_inner>私密</ta_inner></ta_zh>' +
        '<ta_source>2</ta_source><ta_zh class="x">第二段</ta_zh><ta_record>摘要</ta_record>' +
        '<ta_graph_delta>{"content":"建图"}</ta_graph_delta><ta_choices>菜单</ta_choices>';
    assert.equal(storyBody(raw, ['ta_zh']), '第一段\n\n第二段');
    assert.equal(storyBody('<ta_zh>中文</ta_zh><ta_graph_delta>截断的块'), '中文');
    assert.equal(storyBody('普通原文<ta_npc_inner>未完的内心'), '普通原文');
    assert.equal(storyBody('<ta_zh>没有闭合'), '');
    assert.equal(storyBody('<!-- <ta_zh>伪造</ta_zh> --><game>正文</game>'), '正文');
    assert.equal(storyBody('普通原文'), '普通原文');
});

test('only structured plain-text analysis enters the writing reference', () => {
    const notes = parseWritingNotes('\x60\x60\x60json\n{"character":"  甲   犹豫  ","plot":"","extra":"忽略"}\n\x60\x60\x60');
    assert.deepEqual(notes, { character: '甲 犹豫' });
    assert.ok(Object.isFrozen(notes));
    for (const s of ['坏 JSON', '[]', '{}', '{"plot":42}', '{"plot":"<ta_zh>越界"}', '{"plot":"{{macro}}"}']) {
        assert.throws(() => parseWritingNotes(s), Error);
    }
    assert.equal([...parseWritingNotes(JSON.stringify({ threads: '🔹'.repeat(350) })).threads].length, 300);
});
