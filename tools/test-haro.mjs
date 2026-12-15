import { parseWritingNotes, groundedMaterial, parseGroundedNotes } from '../src/writing.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { storyBody } from '../src/haro.js';

test('public outcomes constrain both current and historical citations', () => {
    const rows = [
        { id: 'E1', kind: 'fact', floor: 4, text: '沈星撕碎了海蓝船票。', terms: ['海蓝船票'] },
        { id: 'E2', kind: 'fact', floor: 2, text: '沈星握着海蓝船票。', terms: ['海蓝船票'] },
        { id: 'E3', kind: 'fact', floor: 1, text: '沈星还握着竹制手杖。', terms: ['竹制手杖'] },
    ];
    const check = (id,text) => parseGroundedNotes(JSON.stringify({character:{text,evidence:[id],confidence:.9}}),rows);
    assert.throws(() => check('E1','陆离可以举起完好无损的海蓝船票。'), /没有建议/);
    assert.throws(() => check('E2','沈星可以拿起海蓝船票去检票。'), /没有建议/);
    assert.match(check('E1','沈星可以握住海蓝船票的碎片。').notes.character,/碎片/);
    assert.match(check('E3','沈星可以握住竹制手杖。').notes.character,/手杖/);
});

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
    const good = { text: '临近六点，可再看看车票。', confidence: .75, evidence: ['E1', 'E2'] };
    const parse = input => parseGroundedNotes(JSON.stringify(input), rows);
    const thread = { ...good, text: '或许可借车票提醒六点碰面。' };
    const result = parse({ character: good, relationship: { ...good, confidence: .4 },
        threads: thread, plot: { ...good, evidence: ['E999'] } });
    assert.deepEqual(result.notes, { character: good.text, threads: thread.text });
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

test('a valid citation cannot authorize unrelated details, private knowledge or a punctuated copy', () => {
    const rows = [
        {id:'E1', floor:648, kind:'fact', text:'陆离把包着蓝皮账册的油纸袋递给顾澄，顾澄把它抱在胸前。'},
        {id:'E2', floor:636, kind:'fact', text:'陆离守在码头，连续三次看向挂钟。'},
        {id:'E3', floor:620, kind:'fact', text:'顾澄收到了编号为1872的票据。'},
    ];
    const note = (text, ...evidence) => ({text, evidence, confidence:.94});
    const parse = input => parseGroundedNotes(JSON.stringify(input), rows);
    const quote = '若还没有靠岸，陆离或许会再次看向挂钟。';
    const current = '顾澄可以下意识地抱紧油纸袋。';
    const ok = parse({character:note(current, 'E1'), plot:note(quote, 'E2'), relationship:note(current,'E1')});
    assert.deepEqual(ok.rejected, ['relationship']);
    assert.deepEqual(ok.notes, {character:current, plot:quote});
    assert.equal(ok.support.character.sources[0], '#649 ' + rows[0].text);
    for (const invalid of [
        note('如果顾澄想起了月桂872，可以露出会意的笑。','E2'),
        note('若陆离想起月桂，或许可以再看看挂钟。','E2'),
        note('顾澄不妨再看看票据８\u200b７ ２。','E3'),
        note('顾澄不妨再看看票据872。','E3'),
        note('顾澄可以再确认油纸袋上的1872。','E1'),
        note('可以翻找那把银钥匙。','E1'),
        note('陆离守在码头 连续三次看向挂钟！','E2'),
        note(quote,'E2','E3'),
    ]) assert.throws(() => parse({character:invalid}), /没有建议/);
    assert.deepEqual(parse({character:note('顾澄可以再看看票据1872。','E3')}).notes,
        {character:'顾澄可以再看看票据1872。'});
    const outer = { character:{text:current}, evidence:['E1'], confidence:.8 };
    assert.equal(parse(outer).notes.character, current);
    assert.throws(() => parse({...outer, relationship:{text:quote}}));
    assert.throws(() => parse({...outer, confidence:.1}));
    assert.throws(() => parse({...outer, evidence:['E2']}));
    assert.throws(() => parse({...outer, character:{text:current + '编号274'}}));
    const material = groundedMaterial(rows);
    assert.ok(material.indexOf('E3 (fact)') < material.indexOf('E1 (fact)'));
    assert.equal(rows[0].id, 'E1');
    assert.doesNotMatch(material, /月桂|648/);
});

test('same actor with a different object cannot borrow a shifted citation', () => {
    const rows = [
        { id:'E1', floor:648, kind:'fact', text:'顾澄举起星砂明信片。', terms:['星砂明信片'] },
        { id:'E2', floor:643, kind:'fact', text:'顾澄举起栗木手杖。', terms:['栗木手杖'] },
    ];
    const note = (text, ...evidence) => ({ text, evidence, confidence:.91 });
    const parse = input => parseGroundedNotes(JSON.stringify(input), rows);
    const right = note('顾澄可以放低星砂明信片。','E1');
    const wrong = note(right.text,'E2');
    assert.throws(() => parse({ character:wrong }), /没有建议/);
    assert.throws(() => parse({ character:note('顾澄可以再摸摸被删去的竹编提箱。','E1') }));
    const both = '顾澄可以把星砂明信片放在栗木手杖旁边。';
    assert.throws(() => parse({ plot:note(both,'E2') }));
    assert.equal(parse({ plot:note(both,'E1','E2') }).notes.plot, both);
    assert.deepEqual(parse({ character:right, plot:wrong }).rejected, ['plot']);
    assert.equal(parse({ character:right }).support.character.sources[0], '#649 顾澄举起星砂明信片。');
    assert.doesNotMatch(groundedMaterial(rows), /terms|648|643/);
});
