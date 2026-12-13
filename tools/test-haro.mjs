import { parseWritingNotes, parseGroundedNotes } from '../src/writing.js';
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

test('structured writing accepts verified sources, filters guesses and preserves useful sections', () => {
    const rows = [{ id: 'E1', kind: 'fact', text: '沈星收好了车票', floor: 3 },
        { id: 'E2', kind: 'promise', text: '六点见', floor: 5 }];
    const good = { text: '可看看钟面', confidence: .75, evidence: ['E1', 'E2'] };
    const parse = input => parseGroundedNotes(JSON.stringify(input), rows);
    const result = parse({ character: good, relationship: { ...good, confidence: .4 },
        threads: good, plot: { ...good, evidence: ['E999'] } });
    assert.deepEqual(result.notes, { character: good.text, threads: good.text });
    assert.deepEqual([...result.rejected].sort(), ['plot', 'relationship']);
    assert.deepEqual(result.support.character.floors, [3,5]);
    assert.ok(Object.isFrozen(result.support.character.evidence));
    for (const bad of [null, '无证据', {}, { confidence: 1.01 }, { confidence: '0.9' },
        { evidence: [] }, { evidence: ['E1', 'E3'] }, { text: '沈星收好了车票' },
        { text: '{{setvar::a::x}}' }, { text: '[TA_RUBY_WRITING]' }, { text: '<ta_graph_delta>越界' }]) {
        assert.throws(() => parse({ character: bad && typeof bad === 'object' && Object.keys(bad).length ? { ...good, ...bad } : bad }));
    }
    assert.throws(() => parse({ threads: { ...good, evidence: ['E1'] } }));
});
